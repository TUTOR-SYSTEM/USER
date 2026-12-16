import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limit for this service's own HTTP routes, counted per client IP (`req.ip`, which honours
 * TRUST_PROXY). RabbitMQ handlers are skipped: they come from the gateway, which rate-limits the
 * public API itself, and RPC traffic has no client IP to count.
 */
@Injectable()
export class HttpThrottlerGuard extends ThrottlerGuard {
  protected override shouldSkip(context: ExecutionContext): Promise<boolean> {
    return Promise.resolve(context.getType() !== 'http');
  }
}
