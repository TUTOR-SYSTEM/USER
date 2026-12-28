import { of, throwError } from 'rxjs';
import { RmqRecord } from '@nestjs/microservices';
import { verifyRpcSignature } from '@packages/helpers/rpc-signature.helper';
import { RmqProducer } from '../../../src/features/rabbitmq/rmq.producer';

const SECRET = 'x'.repeat(40);

function makeClient() {
  return { send: jest.fn(() => of('ok')), emit: jest.fn(() => of(undefined)), close: jest.fn() };
}

/** Data of the RmqRecord the producer handed to the client. */
function dataOf(call: unknown[]): Record<string, unknown> {
  return (call[1] as RmqRecord<Record<string, unknown>>).data;
}

describe('RmqProducer rpcSig signing (report F-01, F-07)', () => {
  let user: ReturnType<typeof makeClient>;
  let tutor: ReturnType<typeof makeClient>;
  let third: ReturnType<typeof makeClient>;
  let producer: RmqProducer;

  beforeEach(() => {
    process.env.RPC_KEY_THIRD_USER = SECRET;
    user = makeClient();
    tutor = makeClient();
    third = makeClient();
    producer = new RmqProducer(user as never, tutor as never, third as never);
  });

  afterEach(() => {
    delete process.env.RPC_KEY_THIRD_USER;
    delete process.env.RPC_ACTOR_SECRET;
  });

  it('signs a redis.set on a sensitive key and the MAC verifies', async () => {
    await producer.send('redis.set', { key: 'reset-password-otp:u1', value: '123' });
    const data = dataOf(third.send.mock.calls[0]);
    expect(typeof data.rpcSig).toBe('string');
    expect(verifyRpcSignature('redis.set', data, SECRET)).toBe(true);
  });

  it('signs email.* messages', async () => {
    await producer.send('email.sendVerifyEmail', { to: 'a@b.test' });
    expect(
      verifyRpcSignature('email.sendVerifyEmail', dataOf(third.send.mock.calls[0]), SECRET),
    ).toBe(true);
  });

  it('signs a redis.del emit on a revoked-* key', () => {
    producer.emit('redis.del', { keys: ['revoked-all:u1'] });
    expect(verifyRpcSignature('redis.del', dataOf(third.emit.mock.calls[0]), SECRET)).toBe(true);
  });

  it('leaves only session reads unsigned; any other redis key is signed (S-05)', async () => {
    await producer.send('redis.set', { key: 'cache:x', value: 'v' });
    await producer.send('redis.get', { key: 'session:u1:s1' });
    expect(dataOf(third.send.mock.calls[0]).rpcSig).toBeDefined();
    expect(dataOf(third.send.mock.calls[1]).rpcSig).toBeUndefined();
  });

  // third-service (PR #24) refuses these families unless signed: reset-password guess counters,
  // verify-email resend counter, and the actor replay counter every gateway-signed call goes through.
  it.each([
    'reset-password-email-attempts:abc',
    'reset-password-email-window:abc',
    'verify-email-resend-rate:abc',
    'rpc-actor-replay:sig',
  ])('signs redis.incr on %s and the MAC verifies', async (key) => {
    await producer.send('redis.incr', { key, windowSeconds: 300 }, 1000, 0);
    const data = dataOf(third.send.mock.calls[0]);
    expect(typeof data.rpcSig).toBe('string');
    expect(verifyRpcSignature('redis.incr', data, SECRET)).toBe(true);
  });

  it('signs a redis.del that clears a reset-password window counter', () => {
    producer.emit('redis.del', { keys: ['reset-password-email-window:abc'] });
    expect(verifyRpcSignature('redis.del', dataOf(third.emit.mock.calls[0]), SECRET)).toBe(true);
  });

  it('re-signs every retry, so third-service replay guard never sees the same rpcSig twice', async () => {
    third.send
      .mockReturnValueOnce(throwError(() => new Error('transient')))
      .mockReturnValueOnce(of('ok'));
    await expect(
      producer.send('email.sendPasswordResetOtp', { to: 'a@b.test', otp: '123456' }),
    ).resolves.toBe('ok');
    expect(third.send).toHaveBeenCalledTimes(2);
    const first = dataOf(third.send.mock.calls[0]);
    const second = dataOf(third.send.mock.calls[1]);
    expect(second.rpcSig).not.toBe(first.rpcSig);
    expect(second.rpcSigTs).toBeGreaterThan(first.rpcSigTs as number);
    expect(verifyRpcSignature('email.sendPasswordResetOtp', second, SECRET)).toBe(true);
    // Same logical call: trace headers are kept across attempts.
    const headersOf = (call: unknown[]) => (call[1] as RmqRecord<unknown>).options!.headers;
    expect(headersOf(third.send.mock.calls[1])).toEqual(headersOf(third.send.mock.calls[0]));
  });

  it('re-seals the identity of a notification.* message on retry', async () => {
    third.send
      .mockReturnValueOnce(throwError(() => new Error('transient')))
      .mockReturnValueOnce(of('ok'));
    await producer.send('notification.create', { userId: 'u1', role: 'TUTOR', title: 't' });
    const first = dataOf(third.send.mock.calls[0]);
    const second = dataOf(third.send.mock.calls[1]);
    expect(typeof first.identityBind).toBe('string');
    expect(second.identityBind).not.toBe(first.identityBind);
  });

  it('gives two identical messages sent in the same millisecond different signatures', () => {
    const spy = jest.spyOn(Date, 'now').mockReturnValue(1_900_000_000_000);
    try {
      producer.emit('redis.del', { keys: ['revoked-all:u1'] });
      producer.emit('redis.del', { keys: ['revoked-all:u1'] });
    } finally {
      spy.mockRestore();
    }
    const first = dataOf(third.emit.mock.calls[0]);
    const second = dataOf(third.emit.mock.calls[1]);
    expect(second.rpcSig).not.toBe(first.rpcSig);
    expect(second.rpcSigTs).toBeGreaterThan(first.rpcSigTs as number);
  });

  it('refuses to send a sensitive message without a key for third', async () => {
    delete process.env.RPC_KEY_THIRD_USER;
    delete process.env.RPC_ACTOR_SECRET;
    await expect(producer.send('email.test', {})).rejects.toThrow('RPC_KEY_THIRD_USER must be set');
    expect(third.send).not.toHaveBeenCalled();
  });
});
