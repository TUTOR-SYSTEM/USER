import {
  computeRpcActorSignature,
  verifyRpcActorSignature,
} from '@packages/helpers/rpc-actor-signature.helper';

describe('verifyRpcActorSignature field types (R-01)', () => {
  const secret = 'test-secret-of-at-least-32-characters!!';
  const actor = { actorId: 'a1', actorRole: 'ADMIN', actorSid: '', actorSigTs: Date.now() };
  const actorSig = computeRpcActorSignature(actor, secret);

  it('accepts the hex string', () => {
    expect(verifyRpcActorSignature({ ...actor, actorSig }, secret)).toBe(true);
  });

  it.each([
    ['a byte array', [...Buffer.from(actorSig)]],
    ['a serialised Buffer', Buffer.from(actorSig).toJSON()],
  ])('refuses the same bytes as %s', (_label, forged) => {
    expect(verifyRpcActorSignature({ ...actor, actorSig: forged as never }, secret)).toBe(false);
  });
});
