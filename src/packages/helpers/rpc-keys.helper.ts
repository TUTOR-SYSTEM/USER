/**
 * Per-pair RPC keys (report F-27). Each pair of services shares its own HMAC key, so a service that
 * leaks its key can forge RPC messages only on the pairs it belongs to, not on the others.
 *
 * Env names are fixed per pair (`RPC_KEY_<A>_<B>`). `RPC_ACTOR_SECRET` is the legacy key shared by
 * all services: it is used only for a pair whose own key is unset, so setting every pair key retires
 * it. Remove it then.
 *
 * A responder must also limit what each peer's key may do (`rpcPeerKeys`, `rpcSecretsOfPeers`):
 * a valid MAC only says which pair signed, not that the pair may call that pattern or name that role.
 * With the legacy key every peer looks the same, so those limits only hold with pair keys.
 *
 * Keep this file identical in gateway/src/features/rabbitmq/, user/src/packages/helpers/,
 * tutor/src/packages/helpers/ and third/src/packages/helpers/.
 */
export type RpcService = 'gateway' | 'user' | 'tutor' | 'third';

export const MIN_RPC_KEY_LENGTH = 32;

export const LEGACY_RPC_KEY_ENV = 'RPC_ACTOR_SECRET';

/** Env name of the key shared by each pair, keyed by the two services in either order. */
const PAIR_KEY_ENV: Readonly<Record<string, string>> = {
  'gateway|user': 'RPC_KEY_GATEWAY_USER',
  'gateway|tutor': 'RPC_KEY_GATEWAY_TUTOR',
  'gateway|third': 'RPC_KEY_GATEWAY_THIRD',
  'tutor|third': 'RPC_KEY_TUTOR_THIRD',
  'tutor|user': 'RPC_KEY_TUTOR_USER',
  'third|user': 'RPC_KEY_THIRD_USER',
};

type EnvLike = Record<string, string | undefined>;

function pairEnvName(a: RpcService, b: RpcService): string {
  const name = PAIR_KEY_ENV[`${a}|${b}`] ?? PAIR_KEY_ENV[`${b}|${a}`];
  if (!name) throw new Error(`no RPC key is defined for ${a} <-> ${b}`);
  return name;
}

/** Env names of every pair key that involves `self`. */
function pairEnvNamesOf(self: RpcService): string[] {
  return Object.keys(PAIR_KEY_ENV)
    .filter((pair) => pair.split('|').includes(self))
    .map((pair) => PAIR_KEY_ENV[pair]);
}

function readKey(env: EnvLike, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** The key `self` signs or seals with when it sends to `peer`. */
export function rpcSecretFor(
  self: RpcService,
  peer: RpcService,
  env: EnvLike = process.env,
): string {
  const pair = pairEnvName(self, peer);
  const key = readKey(env, pair) ?? readKey(env, LEGACY_RPC_KEY_ENV);
  if (!key) throw new Error(`${pair} must be set (RPC_ACTOR_SECRET is the rollout fallback)`);
  return key;
}

const SERVICES: readonly RpcService[] = ['gateway', 'user', 'tutor', 'third'];

/** The key `self` accepts from each peer: the pair key, or the legacy key while that is unset. */
export function rpcPeerKeys(
  self: RpcService,
  env: EnvLike = process.env,
): { peer: RpcService; secret: string }[] {
  return SERVICES.filter((peer) => peer !== self).flatMap((peer) => {
    const secret = readKey(env, pairEnvName(self, peer)) ?? readKey(env, LEGACY_RPC_KEY_ENV);
    return secret ? [{ peer, secret }] : [];
  });
}

/** Keys `self` accepts from `peers` only. */
export function rpcSecretsOfPeers(
  self: RpcService,
  peers: readonly RpcService[],
  env: EnvLike = process.env,
): string[] {
  const keys = rpcPeerKeys(self, env).filter(({ peer }) => peers.includes(peer));
  return [...new Set(keys.map(({ secret }) => secret))];
}

/** Every key `self` accepts, for verifying incoming messages. */
export function rpcSecretsFor(self: RpcService, env: EnvLike = process.env): string[] {
  return [...new Set(rpcPeerKeys(self, env).map(({ secret }) => secret))];
}

/**
 * Boot check: `self` needs at least one key and every configured key must be long enough. Returns
 * the keys `rpcSecretsFor` would use.
 */
export function assertRpcKeys(self: RpcService, env: EnvLike = process.env): string[] {
  const names = [...pairEnvNamesOf(self), LEGACY_RPC_KEY_ENV];
  const configured = names.filter((name) => readKey(env, name) !== undefined);
  if (configured.length === 0) {
    throw new Error(`RPC keys for ${self} must be set: ${pairEnvNamesOf(self).join(', ')}`);
  }
  for (const name of configured) {
    const length = (readKey(env, name) ?? '').length;
    if (length < MIN_RPC_KEY_LENGTH) {
      throw new Error(`${name} must be at least ${MIN_RPC_KEY_LENGTH} characters (got ${length})`);
    }
    // The sample value of a template is public: anyone could sign with it.
    if (env.NODE_ENV === 'production' && /replace-with|change[_-]?me/i.test(readKey(env, name)!)) {
      throw new Error(`${name} is still a placeholder value`);
    }
  }
  return rpcSecretsFor(self, env);
}
