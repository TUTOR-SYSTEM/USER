import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { HttpThrottlerGuard } from './http-throttler.guard';

/**
 * Same buckets as the gateway's anonymous (per-IP) limits. This service also listens on HTTP
 * (register, login, refresh, forgot/reset password), so those routes must not be open to floods
 * when reached without the gateway in front.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot([
      { name: 'short', ttl: 1000, limit: 3 }, // 3 per second per IP
      { name: 'medium', ttl: 10000, limit: 20 }, // 20 per 10 seconds per IP
      { name: 'long', ttl: 60000, limit: 100 }, // 100 per minute per IP
    ]),
  ],
  providers: [{ provide: APP_GUARD, useClass: HttpThrottlerGuard }],
})
export class HttpThrottleModule {}
