import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { RmqContext } from '@nestjs/microservices';
import { finalize, Observable } from 'rxjs';

interface AckableChannel {
  ack(message: unknown): void;
}

/**
 * Acknowledges a message once its handler has finished, so `prefetchCount` bounds the work in
 * flight (RabbitMQ ignores it under auto-ack). Failures are acknowledged too: the caller already
 * gets the error reply, and a redelivered signed message would be refused as a replay.
 */
@Injectable()
export class RmqAckInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RmqAckInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'rpc') return next.handle();
    const rmq = context.switchToRpc().getContext<RmqContext>();
    const channel = rmq.getChannelRef() as AckableChannel;
    const message = rmq.getMessage();
    return next.handle().pipe(
      finalize(() => {
        try {
          channel.ack(message);
        } catch (error) {
          this.logger.error(
            `RMQ ack failed for "${rmq.getPattern()}": ${(error as Error).message}`,
          );
        }
      }),
    );
  }
}
