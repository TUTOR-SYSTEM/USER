import { BadRequestException, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ERROR_MESSAGES } from 'src/data/constants';
import { hashData } from '@packages/helpers';
import { AuthService } from 'src/features/auth/auth.service';
import type { UserService } from 'src/features/user/user.service';
import type { RmqProducer } from 'src/features/rabbitmq/rmq.producer';
import { clearSessionCache } from 'src/packages/helpers/session-check.helper';

// user.service pulls in the Drizzle repository (alias not resolvable under jest): stub the class.
jest.mock('src/features/user/user.service', () => ({ UserService: class UserService {} }));

const USER_ID = '6f1c2b4e-9d3a-4c7e-8b21-0a1b2c3d4e5f';
const EMAIL = 'student@example.test';
const env: Record<string, string> = {
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  JWT_ACCESS_EXPIRES_SECONDS: '900',
  JWT_REFRESH_EXPIRES_SECONDS: '3600',
};

const user = (overrides: Record<string, unknown> = {}) => ({
  id: USER_ID,
  email: EMAIL,
  username: 'student1',
  userCode: 'ABC123',
  firstName: 'Ann',
  lastName: 'Le',
  role: 'STUDENT',
  isActive: true,
  emailVerified: true,
  password: '',
  ...overrides,
});

/** In-memory third-service stand-in: string keys, GETDEL and INCR semantics as Redis has them. */
function fakeRmq(ttlSeconds = 900) {
  const store = new Map<string, string>();
  const send = jest.fn(async (pattern: string, payload: Record<string, unknown>) => {
    switch (pattern) {
      case 'redis.set':
        store.set(payload.key as string, payload.value as string);
        return { ok: true };
      case 'redis.get':
        return store.get(payload.key as string) ?? null;
      case 'redis.ttl':
        return ttlSeconds;
      case 'redis.getdel': {
        const value = store.get(payload.key as string) ?? null;
        store.delete(payload.key as string);
        return value;
      }
      case 'redis.incrSet': {
        const { counter, entries } = payload as unknown as {
          counter: { key: string; max: number };
          entries: { key: string; value: string }[];
        };
        const count = Number(store.get(counter.key) ?? 0) + 1;
        store.set(counter.key, String(count));
        if (count <= counter.max) entries.forEach((e) => store.set(e.key, e.value));
        return { count };
      }
      case 'redis.incr': {
        const count = Number(store.get(payload.key as string) ?? 0) + 1;
        store.set(payload.key as string, String(count));
        return { count };
      }
      case 'email.sendPasswordResetOtp':
        return { id: 'mail-1' };
      default:
        throw new Error(`unexpected ${pattern}`);
    }
  });
  const emit = jest.fn(async (pattern: string, payload: { keys: string[] }) => {
    if (pattern === 'redis.del') payload.keys.forEach((k) => store.delete(k));
  });
  return { store, send, emit };
}

const statusOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof HttpException ? error.getStatus() : error),
  );

describe('AuthService atomic reset and per-account lockout', () => {
  let rmq: ReturnType<typeof fakeRmq>;
  let userService: Record<string, jest.Mock>;
  let correctHash: string;

  beforeAll(async () => {
    correctHash = await hashData('correct-password');
  });

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    clearSessionCache();
    rmq = fakeRmq();
    userService = {
      getUserByField: jest.fn().mockResolvedValue([user({ password: correctHash })]),
      updateUserPasswordService: jest.fn().mockResolvedValue({}),
      setEmailVerifiedService: jest.fn().mockResolvedValue({ id: USER_ID, emailVerified: true }),
    };
  });

  const build = (overrides: Record<string, string> = {}) => {
    const config = {
      get: (key: string) => ({ ...env, ...overrides })[key],
    } as unknown as ConfigService;
    return new AuthService(
      userService as unknown as UserService,
      new JwtService({}),
      rmq as unknown as RmqProducer,
      config,
    );
  };

  describe('reset password (one-time 6-digit code)', () => {
    /** Requests a code the way the endpoint does, then reads it from the mail payload. */
    let key = '';
    const issueCode = async (service: AuthService, target: object = { email: EMAIL }) => {
      ({ key } = await service.forgotPasswordService(target));
      await new Promise((resolve) => setImmediate(resolve));
      const mail = rmq.send.mock.calls
        .filter(([p]) => p === 'email.sendPasswordResetOtp')
        .pop();
      return (mail?.[1] as { otp: string }).otp;
    };
    const wrongCode = (otp: string) => (otp === '000000' ? '111111' : '000000');
    const reset = (service: AuthService, otp: string) =>
      service.resetPasswordService({
        key,
        otp,
        password: 'Abcdef1!',
        confirmPassword: 'Abcdef1!',
      } as never);

    it('resets the password with the emailed code and removes the code from Redis', async () => {
      const service = build();
      const otp = await issueCode(service);
      expect(otp).toMatch(/^\d{6}$/);

      await expect(reset(service, otp)).resolves.toEqual({ ok: true });

      expect(rmq.send).toHaveBeenCalledWith(
        'redis.getdel',
        { key: `reset-password-otp:${key}` },
        expect.any(Number),
        0,
      );
      expect(rmq.store.has(`reset-password-otp:${key}`)).toBe(false);
      expect(userService.updateUserPasswordService).toHaveBeenCalledTimes(1);
    });

    it('lets exactly one of two concurrent resets with the same code succeed', async () => {
      const service = build();
      const otp = await issueCode(service);

      const results = await Promise.allSettled([reset(service, otp), reset(service, otp)]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(BadRequestException);
      expect(rejected.reason.message).toBe(ERROR_MESSAGES.INVALID_RESET_OTP);
      expect(userService.updateUserPasswordService).toHaveBeenCalledTimes(1);
    });

    it('rejects a wrong code without changing the password', async () => {
      const service = build();
      const otp = await issueCode(service);

      await expect(reset(service, wrongCode(otp))).rejects.toMatchObject({
        message: ERROR_MESSAGES.INVALID_RESET_OTP,
      });
      expect(userService.updateUserPasswordService).not.toHaveBeenCalled();
    });

    it('burns the code after 5 wrong guesses, even when the right code comes next', async () => {
      const service = build();
      const otp = await issueCode(service);

      for (let i = 0; i < 5; i++) {
        await expect(reset(service, wrongCode(otp))).rejects.toBeInstanceOf(BadRequestException);
      }

      expect(await statusOf(reset(service, otp))).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(userService.updateUserPasswordService).not.toHaveBeenCalled();
    });

    it('invalidates the previous code when a new one is requested', async () => {
      const service = build();
      const first = await issueCode(service);
      const second = await issueCode(service, { key });
      if (first === second) return; // 1-in-a-million collision: nothing to assert.

      await expect(reset(service, first)).rejects.toBeInstanceOf(BadRequestException);
      await expect(reset(service, second)).resolves.toEqual({ ok: true });
    });
  });

  describe('per-account lockout', () => {
    const wrongPassword = (service: AuthService) =>
      statusOf(service.loginService({ email: EMAIL, password: 'wrong-password' }));

    it('rejects with 401 until the limit, then 429 even for the correct password', async () => {
      const service = build();

      for (let i = 0; i < 5; i++) {
        expect(await wrongPassword(service)).toBe(HttpStatus.UNAUTHORIZED);
      }
      const locked = await statusOf(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      );

      expect(locked).toBe(HttpStatus.TOO_MANY_REQUESTS);
      // INCR is sent with no retry so a lost reply cannot count one failed sign-in twice.
      expect(rmq.send).toHaveBeenCalledWith(
        'redis.incr',
        expect.objectContaining({ windowSeconds: 900 }),
        expect.any(Number),
        0,
      );
    });

    it('answers a locked identifier the same way whether or not the account exists', async () => {
      const service = build();
      userService.getUserByField.mockResolvedValue([]);

      for (let i = 0; i < 5; i++) {
        await wrongPassword(service);
      }

      await expect(wrongPassword(service)).resolves.toBe(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('counts per (client IP, account): another IP is not locked out by one IP failing', async () => {
      const service = build();
      userService.getUserByField.mockResolvedValue([]);
      const fromIp = (ip: string) =>
        statusOf(service.loginService({ email: EMAIL, password: 'wrong-password' }, ip));

      for (let i = 0; i < 5; i++) {
        await fromIp('10.0.0.1');
      }

      await expect(fromIp('10.0.0.1')).resolves.toBe(HttpStatus.TOO_MANY_REQUESTS);
      await expect(fromIp('10.0.0.2')).resolves.toBe(HttpStatus.UNAUTHORIZED);
    });

    it('returns the lockout message key, not an account-specific one', async () => {
      const service = build({ LOGIN_MAX_ATTEMPTS: '1' });
      await wrongPassword(service);

      await expect(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      ).rejects.toMatchObject({
        message: expect.stringContaining(ERROR_MESSAGES.TOO_MANY_LOGIN_ATTEMPTS),
      });
    });

    it('reports how many minutes remain before the lock lifts', async () => {
      rmq = fakeRmq(125);
      const service = build({ LOGIN_MAX_ATTEMPTS: '1' });
      await wrongPassword(service);

      await expect(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      ).rejects.toMatchObject({
        message: `${ERROR_MESSAGES.TOO_MANY_LOGIN_ATTEMPTS_WAIT}: 3`,
      });
    });

    it('falls back to the full window when the TTL cannot be read', async () => {
      const service = build({ LOGIN_MAX_ATTEMPTS: '1', LOGIN_ATTEMPT_WINDOW_SECONDS: '120' });
      const real = rmq.send.getMockImplementation()!;
      rmq.send.mockImplementation((pattern: string, payload: Record<string, unknown>) =>
        pattern === 'redis.ttl' ? Promise.reject(new Error('timeout')) : real(pattern, payload),
      );
      await wrongPassword(service);

      await expect(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      ).rejects.toMatchObject({
        message: `${ERROR_MESSAGES.TOO_MANY_LOGIN_ATTEMPTS_WAIT}: 2`,
      });
    });

    it('clears the counter after a successful sign-in', async () => {
      const service = build();
      await wrongPassword(service);
      await wrongPassword(service);

      await service.loginService({ email: EMAIL, password: 'correct-password' });

      expect(rmq.emit).toHaveBeenCalledWith('redis.del', {
        keys: [
          expect.stringMatching(/^login-fail:[0-9a-f]{64}$/),
          expect.stringMatching(/^login-fail:[0-9a-f]{64}$/),
        ],
      });
      // Both the (IP, account) counter and the account-wide counter are cleared.
      expect([...rmq.store.keys()].filter((k) => k.startsWith('login-fail:'))).toHaveLength(0);
    });

    it('does not lock the owner out after many successful sign-ins in one window', async () => {
      const service = build({ LOGIN_ACCOUNT_MAX_ATTEMPTS: '3' });
      for (let i = 0; i < 5; i += 1) {
        await expect(
          service.loginService({ email: EMAIL, password: 'correct-password' }, `10.0.1.${i}`),
        ).resolves.toBeDefined();
      }
    });

    it('locks an account across IPs after the account-wide limit, even if no single IP is locked', async () => {
      const service = build({ LOGIN_ACCOUNT_MAX_ATTEMPTS: '3' });
      userService.getUserByField.mockResolvedValue([]);
      const fromIp = (ip: string) =>
        statusOf(service.loginService({ email: EMAIL, password: 'wrong-password' }, ip));

      await fromIp('10.0.0.1');
      await fromIp('10.0.0.2');
      await fromIp('10.0.0.3');

      await expect(fromIp('10.0.0.4')).resolves.toBe(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('never stores the email in plain text in the counter key', async () => {
      const service = build();
      await wrongPassword(service);

      const keys = [...rmq.store.keys()];
      expect(keys.every((k) => !k.includes(EMAIL))).toBe(true);
    });

    it('reads LOGIN_MAX_ATTEMPTS from config', async () => {
      const service = build({ LOGIN_MAX_ATTEMPTS: '2' });
      await wrongPassword(service);
      await wrongPassword(service);

      await expect(wrongPassword(service)).resolves.toBe(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('falls back to the default when LOGIN_MAX_ATTEMPTS is not a positive integer', async () => {
      const service = build({ LOGIN_MAX_ATTEMPTS: 'banana' });
      for (let i = 0; i < 4; i++) {
        await wrongPassword(service);
      }

      expect(await wrongPassword(service)).toBe(HttpStatus.UNAUTHORIZED);
      expect(await wrongPassword(service)).toBe(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('fails closed (503) when the counter cannot be read', async () => {
      const service = build();
      const real = rmq.send.getMockImplementation()!;
      rmq.send.mockImplementation((pattern: string, payload: Record<string, unknown>) =>
        pattern === 'redis.incr' ? Promise.reject(new Error('timeout')) : real(pattern, payload),
      );

      await expect(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      ).rejects.toMatchObject({ message: ERROR_MESSAGES.SESSION_CHECK_UNAVAILABLE });
    });

    it('applies the same lockout to the userCode sign-in', async () => {
      const service = build({ LOGIN_MAX_ATTEMPTS: '1' });
      userService.getUserByField.mockResolvedValue([user({ password: correctHash })]);
      const dto = { userCode: 'ABC123', password: 'wrong-password', role: 'STUDENT' };

      await expect(service.loginByUserCodeService(dto as never)).rejects.toBeInstanceOf(
        HttpException,
      );
      await expect(
        service.loginByUserCodeService({ ...dto, password: 'correct-password' } as never),
      ).rejects.toMatchObject({
        message: expect.stringContaining(ERROR_MESSAGES.TOO_MANY_LOGIN_ATTEMPTS),
      });
    });
  });

  describe('race and storage failures (Login / refresh / logout)', () => {
    it('lets only the limit through when parallel attempts run at once', async () => {
      const service = build();
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          statusOf(service.loginService({ email: EMAIL, password: 'wrong-password' })),
        ),
      );

      expect(results.filter((s) => s === HttpStatus.UNAUTHORIZED)).toHaveLength(5);
      expect(results.filter((s) => s === HttpStatus.TOO_MANY_REQUESTS)).toHaveLength(15);
    });

    it('answers 503 when the session cannot be stored after a correct password', async () => {
      const service = build();
      const real = rmq.send.getMockImplementation()!;
      rmq.send.mockImplementation((pattern: string, payload: Record<string, unknown>) =>
        pattern === 'redis.set'
          ? Promise.reject(new Error('amqp://admin:secret@broker'))
          : real(pattern, payload),
      );

      await expect(
        service.loginService({ email: EMAIL, password: 'correct-password' }),
      ).rejects.toMatchObject({ message: ERROR_MESSAGES.SESSION_CHECK_UNAVAILABLE });
    });

    it('puts the refresh hash back when storing the new pair fails, so the client can retry', async () => {
      const service = build();
      const login = await service.loginService({ email: EMAIL, password: 'correct-password' });
      const real = rmq.send.getMockImplementation()!;
      let failSet = true; // only the first store fails; the hash restore must get through
      rmq.send.mockImplementation((pattern: string, payload: Record<string, unknown>) =>
        pattern === 'redis.set' && failSet
          ? ((failSet = false), Promise.reject(new Error('timeout')))
          : real(pattern, payload),
      );

      await expect(
        service.refreshTokens({ refreshToken: login.refreshToken }),
      ).rejects.toMatchObject({ message: ERROR_MESSAGES.SESSION_CHECK_UNAVAILABLE });

      failSet = false;
      await expect(
        service.refreshTokens({ refreshToken: login.refreshToken }),
      ).resolves.toMatchObject({ accessToken: expect.any(String) });
    });
  });
});
