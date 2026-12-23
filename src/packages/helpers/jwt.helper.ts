import { randomUUID } from 'node:crypto';

/**
 * Narrow contract for signing — `JwtService` from `@nestjs/jwt` satisfies this structurally
 * and avoids type-resolution noise from recommended-type-checked ESLint in some setups.
 */
export type JwtSignContract = {
  signAsync: (payload: object, options: { secret: string; expiresIn: number }) => Promise<string>;
};

/**
 * TTL mặc định (giây). Ghi đè bằng env:
 * - `JWT_ACCESS_EXPIRES_SECONDS` (mặc định 3 giờ)
 * - `JWT_REFRESH_EXPIRES_SECONDS` (mặc định 7 ngày)
 *
 * Secret: dùng UUID (v4) trong `.env` cho `JWT_ACCESS_SECRET` và `JWT_REFRESH_SECRET`
 * (xem `.env.example`).
 */
export const DEFAULT_JWT_ACCESS_EXPIRES_SECONDS = 60 * 60 * 3; // 3h
export const DEFAULT_JWT_REFRESH_EXPIRES_SECONDS = 60 * 60 * 24 * 7; // 7d

export type JwtTokenTyp = 'access' | 'refresh';

/** Matches DB `user_role` enum — embedded on access JWTs for route guards. */
export type JwtUserRole = 'STUDENT' | 'ADMIN' | 'TUTOR' | 'PARENT';

/** `sid` ties the token to one login session (see `session.helper.ts`). Tokens without it are legacy. */
export type JwtAccessPayload = {
  sub: string;
  email: string;
  typ: 'access';
  role: JwtUserRole;
  sid: string;
  /** Present only while the account still has a temporary password. Other services refuse such tokens. */
  mustChangePassword?: true;
};

export type JwtRefreshPayload = {
  sub: string;
  email: string;
  typ: 'refresh';
  sid: string;
  /** Random per issue, so two refreshes in the same second still produce different tokens. */
  jti: string;
};

export type JwtPayload = JwtAccessPayload | JwtRefreshPayload;

/** Secrets + TTLs for access and refresh JWTs */
export type JwtTokensConfig = {
  accessSecret: string;
  accessExpiresIn: number;
  refreshSecret: string;
  refreshExpiresIn: number;
};

export async function signAccessToken(
  jwtService: JwtSignContract,
  payload: Pick<JwtAccessPayload, 'sub' | 'email' | 'role' | 'sid' | 'mustChangePassword'>,
  config: JwtTokensConfig,
): Promise<string> {
  const body: JwtAccessPayload = { ...payload, typ: 'access' };
  return jwtService.signAsync(body, {
    secret: config.accessSecret,
    expiresIn: config.accessExpiresIn,
  });
}

/**
 * The parts of a refresh token that differ per issue. Signing the same payload with the same issue
 * gives the same token again, so a token can be re-sent without ever being stored.
 */
export type RefreshTokenIssue = { jti: string; iat: number };

export const newRefreshTokenIssue = (): RefreshTokenIssue => ({
  jti: randomUUID(),
  iat: Math.floor(Date.now() / 1000),
});

export async function signRefreshToken(
  jwtService: JwtSignContract,
  payload: Pick<JwtRefreshPayload, 'sub' | 'email' | 'sid'>,
  config: JwtTokensConfig,
  issue: RefreshTokenIssue = newRefreshTokenIssue(),
): Promise<string> {
  const body = { ...payload, typ: 'refresh', jti: issue.jti, iat: issue.iat };
  return jwtService.signAsync(body, {
    secret: config.refreshSecret,
    expiresIn: config.refreshExpiresIn,
  });
}
