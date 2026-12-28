import { createHash } from 'node:crypto';

/**
 * One-time "set your password" link for a parent account created by a tutor/admin (S5 follow-up).
 * The token is a random jti kept in Redis under `parent-setup:<jti>` for PARENT_SETUP_TTL_SECONDS. It
 * is bound to the parent's id and address; consuming it (GETDEL) proves the caller controls the mailbox.
 *
 * Keep in step with the matching mail link in third-service (email.sendParentLinked).
 */
export const PARENT_SETUP_TTL_SECONDS = 7 * 24 * 60 * 60;

export const parentSetupRedisKey = (jti: string) => `parent-setup:${jti}`;

export interface ParentSetupToken {
  userId: string;
  email: string;
  /** Fingerprint of the password hash at issue time; a later password write voids the link. */
  passwordStamp?: string;
}

export const passwordStamp = (passwordHash: string | null | undefined): string =>
  createHash('sha256')
    .update(passwordHash ?? '')
    .digest('hex')
    .slice(0, 32);

/** Parses the stored record; anything malformed is treated as "no such token". */
export function parseParentSetupToken(raw: string | null | undefined): ParentSetupToken | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ParentSetupToken>;
    if (typeof value.userId !== 'string' || typeof value.email !== 'string') return null;
    return {
      userId: value.userId,
      email: value.email,
      ...(typeof value.passwordStamp === 'string' ? { passwordStamp: value.passwordStamp } : {}),
    };
  } catch {
    return null;
  }
}
