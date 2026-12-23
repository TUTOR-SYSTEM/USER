/**
 * Key families that hold sessions, refresh hashes, reset codes, verification tokens and
 * rate-limit counters (report F-01, F-04). Shared by the HTTP controller (always refused) and the
 * RPC signature rule (refused unless the caller signs the message).
 */
export const SENSITIVE_KEY_PREFIXES: readonly string[] = [
  'session:',
  'login-session:',
  'reset-password:',
  // Password-reset code hashes and their attempt counters (no colon: covers both key shapes).
  'reset-password-otp',
  'refresh:',
  'refresh-token:',
  // Single-use email verification tokens.
  'verify-email:',
  // Session / user revocation markers that in-flight refreshes check.
  'revoked-',
  // Brute-force and rate-limit counters: resetting them unlocks accounts.
  'current-password-attempts:',
  'forgot-password-rate:',
  'login-fail:',
  // Infrastructure throttling counters written inside third: token bucket, upload quota and
  // per-recipient mail quota. Deleting or poisoning them disables rate limiting (report F-23).
  'ratelimit:',
  'upload-rate:',
  'mail-rate:',
  // Counters and replay markers written by `user` (they are in INCR_ALLOWED_PREFIXES below).
  // Without them here, an unsigned `redis.del`/`redis.set` on the queue could reset the
  // reset-password / verify-email limits or wipe the actor replay markers.
  'reset-password-email-attempts:',
  'reset-password-email-window:',
  'verify-email-resend-rate:',
  'rpc-actor-replay:',
  // S5: per-actor budget of parent-email lookups in student create/update (written by `user`).
  'student-create-rate:',
  // One-time parent "set your password" links written by `user` (S5 follow-up).
  'parent-setup:',
  // rpcSig / identity-seal replay markers written by third itself (RpcReplayGuard).
  'rpc-replay:',
];

/** Read-only calls on these families need no signature (the gateway's session check reads them). */
export const UNSIGNED_READABLE_PREFIXES: readonly string[] = ['session:'];

export const REDIS_TTL_MAX_SECONDS = 30 * 24 * 60 * 60;
export const REDIS_WINDOW_MAX_SECONDS = 24 * 60 * 60;
export const REDIS_MAX_KEYS_PER_CALL = 100;

/**
 * Key families `redis.incr` may count (report F-11). These are the only counters the callers
 * (`user` login lockout, reset-code attempts, forgot-password rate limit, current-password
 * attempts, RPC actor replay) use. Anything else is refused, so a caller cannot create arbitrary
 * counters or touch a family outside its own contract.
 */
export const INCR_ALLOWED_PREFIXES: readonly string[] = [
  'login-fail:',
  'reset-password-otp-attempts:',
  'reset-password-otp-window:',
  'forgot-password-rate:',
  'current-password-attempts:',
  'rpc-actor-replay:',
  // Per-recipient mail counters written by EmailRpcController (report F-07, fixed in F-21).
  'mail-rate:',
  // Address-based reset/verify counters written by `user`. Its policy copy already lists them
  // (fix(auth) dd18bef); third must accept them or `redis.incr` fails with 400 (same class as F-21).
  'reset-password-email-attempts:',
  'reset-password-email-window:',
  'verify-email-resend-rate:',
  // S5: per-actor parent-email lookup budget (written by `user`, see student.service).
  'student-create-rate:',
];

function hasPrefix(key: unknown, prefixes: readonly string[]): boolean {
  if (typeof key !== 'string') return false;
  const lowered = key.toLowerCase();
  return prefixes.some((prefix) => lowered.startsWith(prefix));
}

export function isSensitiveRedisKey(key: unknown): boolean {
  return hasPrefix(key, SENSITIVE_KEY_PREFIXES);
}

export function isIncrAllowedKey(key: unknown): boolean {
  return hasPrefix(key, INCR_ALLOWED_PREFIXES);
}

export function isUnsignedReadableKey(key: unknown): boolean {
  return hasPrefix(key, UNSIGNED_READABLE_PREFIXES);
}

const READ_PATTERNS = new Set(['redis.get', 'redis.exists', 'redis.ttl']);

/** Keys a `redis.*` payload addresses. Non-array `keys` yields none; the controller rejects it. */
export function redisKeysOf(pattern: string, data: unknown): unknown[] {
  const d = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  if (pattern === 'redis.del') return Array.isArray(d.keys) ? d.keys : [];
  if (pattern === 'redis.delByPrefix') return [d.prefix];
  return [d.key];
}

/**
 * Policy: which RPC messages must carry a valid rpcSig. `email.*` always does;
 * `redis.*` does when it touches a sensitive family (except unsigned reads of session keys).
 * Non-sensitive keys are unchanged.
 */
export function requiresRpcSignature(pattern: string, data: unknown): boolean {
  if (pattern.startsWith('email.')) return true;
  if (!pattern.startsWith('redis.')) return false;
  // Counts and writes several keys at once: always signed, whatever the keys are.
  if (pattern === 'redis.incrSet') return true;
  const sensitive = redisKeysOf(pattern, data).filter(isSensitiveRedisKey);
  if (sensitive.length === 0) return false;
  if (READ_PATTERNS.has(pattern) && sensitive.every(isUnsignedReadableKey)) return false;
  return true;
}
