import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { RmqContext } from '@nestjs/microservices';
import { Observable } from 'rxjs';
import { ERROR_MESSAGES } from 'src/data/constants';
import { verifyRpcBindSignature } from '@packages/helpers/rpc-actor-signature.helper';
import { rpcSecretsOfPeers, type RpcService } from '@packages/helpers/rpc-keys.helper';

const TUTOR_PATTERNS = new Set(['user.linkStudentsToTutor', 'user.releaseStudentParent']);

/**
 * A gateway-signed actor must arrive with the pattern and payload it was signed for. The actor
 * signature alone does not cover them, so a captured envelope could be re-sent with another `id` or
 * on another pattern. Runs before the replay interceptor: a tampered copy is refused without
 * burning the signature of the genuine one.
 *
 * Only RPC calls carrying `actorSig` are checked.
 */
@Injectable()
export class RpcActorBindingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'rpc') return next.handle();
    const data = context.switchToRpc().getData<{ actorSig?: unknown } | undefined>();
    if (data?.actorSig === undefined) return next.handle();
    // A signature of any other type is a forgery attempt, never "unsigned".
    if (typeof data.actorSig !== 'string') {
      throw new ForbiddenException(ERROR_MESSAGES.FORBIDDEN_USER_ACTION);
    }
    const pattern = context.switchToRpc().getContext<RmqContext>().getPattern();
    // S-04: tutor-service only calls the two link patterns; everything else is the gateway's.
    const peers: RpcService[] = TUTOR_PATTERNS.has(pattern) ? ['gateway', 'tutor'] : ['gateway'];
    const verified = rpcSecretsOfPeers('user', peers).some((secret) =>
      verifyRpcBindSignature(pattern, data, secret),
    );
    if (!verified) {
      throw new ForbiddenException(ERROR_MESSAGES.FORBIDDEN_USER_ACTION);
    }
    return next.handle();
  }
}
