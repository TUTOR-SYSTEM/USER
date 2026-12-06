import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ALLOW_WHILE_MUST_CHANGE_PASSWORD_KEY, IS_PUBLIC_KEY } from '@packages/decorators';
import { ERROR_MESSAGES } from 'src/data/constants';
import { PrismaService } from '../../database/database.module';
import type { Request } from 'express';

import { checkUuidValid, isSessionActive, type JwtUserRole } from '@packages/helpers';
import { RmqProducer } from '../../features/rabbitmq/rmq.producer';

/** Access-token payload shape (matches access JWTs from `signAccessToken`). */
export type JwtGuardUser = {
  id: string;
  email: string;
  typ: 'access';
  role: JwtUserRole;
  /** Login session the token belongs to; the session must still exist in Redis. */
  sid: string;
};

type RequestWithUser = Request & { user?: JwtGuardUser };

function bearerToken(authorization: string | undefined): string | undefined {
  if (!authorization || typeof authorization !== 'string') {
    return undefined;
  }
  // RFC 7235: the auth scheme is case-insensitive; tolerate more than one space after it.
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1];
}

const JWT_ROLES: readonly JwtUserRole[] = ['STUDENT', 'ADMIN', 'TUTOR', 'PARENT'];

/** An unknown role in a signed token is refused, never silently widened to a default role. */
function parseJwtUserRole(value: unknown): JwtUserRole {
  if (typeof value === 'string' && (JWT_ROLES as readonly string[]).includes(value)) {
    return value as JwtUserRole;
  }
  throw new UnauthorizedException('Unauthorized ...');
}

function parseAccessPayload(decoded: unknown): JwtGuardUser {
  if (typeof decoded !== 'object' || decoded === null) {
    throw new UnauthorizedException('Unauthorized ...');
  }
  const o = decoded as Record<string, unknown>;
  if (o.typ !== 'access' || typeof o.sub !== 'string' || typeof o.email !== 'string') {
    throw new UnauthorizedException('Unauthorized ...');
  }
  // Legacy access tokens without a session id cannot be revoked, so they are refused.
  if (typeof o.sid !== 'string' || !checkUuidValid({ data: o.sid })) {
    throw new UnauthorizedException('Unauthorized ...');
  }
  return {
    id: o.sub,
    email: o.email,
    typ: 'access',
    role: parseJwtUserRole(o.role),
    sid: o.sid,
  };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
    private readonly db: PrismaService,
    private readonly rmqProducer: RmqProducer,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = bearerToken(request.headers.authorization);

    if (!token) {
      throw new UnauthorizedException('Unauthorized ...');
    }

    // Same resolution as the signer: trim blank values and only then fall back to JWT_SECRET.
    const accessSecret =
      this.configService.get<string>('JWT_ACCESS_SECRET')?.trim() ||
      this.configService.get<string>('JWT_SECRET')?.trim();
    if (!accessSecret) {
      throw new UnauthorizedException('Unauthorized ...');
    }

    let decoded: unknown;
    try {
      decoded = this.jwtService.verify(token, {
        secret: accessSecret,
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException('Unauthorized ...');
    }

    const payload = parseAccessPayload(decoded);
    // Fail-closed by default: a logged-out (or deactivated/deleted) session stops working at once.
    const sessionActive = await isSessionActive(this.rmqProducer, payload.id, payload.sid, {
      failOpen: this.configService.get<string>('SESSION_CHECK_FAIL_OPEN') === 'true',
    });
    if (!sessionActive) {
      throw new UnauthorizedException('Unauthorized ...');
    }
    request.user = payload;

    const user = await this.db.user.findUnique({
      where: { id: payload.id },
      select: { id: true, isActive: true, role: true, mustChangePassword: true },
    });

    // The role in the token must still be the role in the DB (a demotion must bite at once).
    if (!user || user.isActive === false || user.role !== payload.role) {
      throw new UnauthorizedException('Unauthorized ...');
    }

    // A temporary password only opens the routes that replace it (changePassword); everything else waits.
    if (user.mustChangePassword === true) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        ALLOW_WHILE_MUST_CHANGE_PASSWORD_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (allowed !== true) {
        throw new ForbiddenException(ERROR_MESSAGES.MUST_CHANGE_PASSWORD);
      }
    }

    return true;
  }
}
