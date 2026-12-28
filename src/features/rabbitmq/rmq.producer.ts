import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ClientProxy, RmqRecord } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { randomUUID } from 'node:crypto';
import {
  CORRELATION_ID_HEADER,
  getRequestContext,
  PARENT_TRACE_ID_HEADER,
  SERVICE_NAME_HEADER,
  TRACE_ID_HEADER,
} from '@packages/context/request-context';
import { requiresRpcSignature } from '@packages/helpers/redis-keys.policy';
import { sealRpcIdentity } from '@packages/helpers/rpc-identity.helper';
import { signRpcMessage } from '@packages/helpers/rpc-signature.helper';
import { rpcSecretFor, type RpcService } from '@packages/helpers/rpc-keys.helper';
import {
  resolveRmqTarget,
  RmqTarget,
  THIRD_SERVICE,
  TUTOR_SERVICE,
  USER_SERVICE,
} from './rmq.constants';

const SERVICE_NAME = 'user-service';

/**
 * Wraps the payload in an `RmqRecord` so the trace headers ride as AMQP message headers
 * (`properties.headers`) instead of changing the payload any `@Payload()` handler receives.
 * `correlationId` is reused from the current `RequestContext` for the whole distributed flow,
 * a fresh `traceId` identifies this hop, and `parentTraceId` links back to the hop that triggered it.
 */
function withTraceHeaders<T>(message: T): {
  record: RmqRecord<T>;
  headers: Record<string, string>;
} {
  const ctx = getRequestContext();
  const headers = {
    [CORRELATION_ID_HEADER]: ctx?.correlationId ?? randomUUID(),
    [TRACE_ID_HEADER]: randomUUID(),
    [PARENT_TRACE_ID_HEADER]: ctx?.traceId ?? '',
    [SERVICE_NAME_HEADER]: SERVICE_NAME,
  };
  return { record: new RmqRecord<T>(message, { headers }), headers };
}

let lastSignatureTs = 0;

/**
 * Timestamp for a signature or an identity seal: the wall clock, but never the same value twice in
 * this process. third-service honours each signature once (replay guard), and two identical messages
 * signed in the same millisecond (say the same `redis.del` emitted twice) would carry the same
 * signature, so the second would be refused as a replay.
 */
export function nextSignatureTs(now: number = Date.now()): number {
  lastSignatureTs = now > lastSignatureTs ? now : lastSignatureTs + 1;
  return lastSignatureTs;
}

/**
 * Signs a message whose pattern the third-service verifies (report F-01, F-07): `email.*` always,
 * `redis.*` on a sensitive key family. Other messages pass through unchanged.
 */
function withRpcSignature<T>(message: T, pattern: string): T {
  if (!requiresRpcSignature(pattern, message)) return message;
  const secret = rpcSecretFor('user', 'third');
  return signRpcMessage(message as object, pattern, secret, nextSignatureTs()) as unknown as T;
}

/**
 * Seals the identity (role) of a `notification.*` message for third-service, which honours the role
 * it names only when sealed with RPC_ACTOR_SECRET (see rpc-identity.helper.ts). Other messages pass.
 */
function withIdentitySeal<T>(message: T, pattern: string): T {
  if (!pattern.startsWith('notification.')) return message;
  return sealRpcIdentity(
    message,
    pattern,
    rpcSecretFor('user', peerOf(pattern)),
    nextSignatureTs(),
  );
}

/** The service a pattern is routed to, named as in the per-pair RPC keys (rpc-keys.helper.ts). */
function peerOf(pattern: string): RpcService {
  const target = resolveRmqTarget(pattern);
  if (target === TUTOR_SERVICE) return 'tutor';
  if (target === THIRD_SERVICE) return 'third';
  throw new Error(`no RPC key between user and ${target} (pattern ${pattern})`);
}

/** Broker connection errors embed the AMQP URL with its user and password. */
export function redactConnectionSecrets(text: string): string {
  return text.replace(/(amqps?:\/\/)[^\s"'/@]+@/gi, '$1***@');
}

/** A slow `email.*` can time out here and still be delivered: repeating it sends a second mail. */
const isRepeatUnsafe = (pattern: string, timedOut: boolean): boolean =>
  timedOut && pattern.startsWith('email.');

/** The responder answered and refused: asking again cannot change that. */
function isRpcBusinessError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || error instanceof Error) return false;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' && status >= 400 && status < 500;
}

interface RpcErrorPayload {
  statusCode?: number;
  message?: string | string[];
  errors?: unknown;
  serviceName?: string;
  /** Raw cause of a transport/local failure. Logged only, never sent back to the caller. */
  detail?: string;
}

/**
 * What the caller sees for a failure that is not a downstream RPC error (broker down, wrong
 * credentials, a local exception). The raw cause can hold the broker URL with its user and password,
 * or internal host names, so it goes to the log only.
 */
export const RMQ_INTERNAL_ERROR_MESSAGE = 'Internal service error';

function toRpcErrorPayload(raw: unknown): RpcErrorPayload {
  if (typeof raw === 'object' && raw !== null && !(raw instanceof Error)) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.message === 'string' || Array.isArray(obj.message)) {
      return {
        statusCode: typeof obj.statusCode === 'number' ? obj.statusCode : undefined,
        message: obj.message,
        errors: obj.errors,
        serviceName: typeof obj.serviceName === 'string' ? obj.serviceName : undefined,
      };
    }
    // Not a real RPC error payload — e.g. an amqplib/amqp-connection-manager connection
    // failure shaped like `{ err: {}, url: '...' }` (wrong RABBITMQ_URL/credentials, broker
    // down). The real cause goes to the log (`detail`); the caller gets a generic message.
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: RMQ_INTERNAL_ERROR_MESSAGE,
      detail: JSON.stringify(obj),
    };
  }
  const detail = raw instanceof Error ? raw.message : String(raw);
  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    message: RMQ_INTERNAL_ERROR_MESSAGE,
    detail,
  };
}

@Injectable()
export class RmqProducer implements OnModuleDestroy {
  private readonly logger = new Logger(RmqProducer.name);
  private readonly clients: Record<RmqTarget, ClientProxy>;

  constructor(
    @Inject(USER_SERVICE) userClient: ClientProxy,
    @Inject(TUTOR_SERVICE) tutorClient: ClientProxy,
    @Inject(THIRD_SERVICE) thirdClient: ClientProxy,
  ) {
    this.clients = {
      [USER_SERVICE]: userClient,
      [TUTOR_SERVICE]: tutorClient,
      [THIRD_SERVICE]: thirdClient,
    };

    this.logger.log(
      `✅ RabbitMQ clients initialized: ${[USER_SERVICE, TUTOR_SERVICE, THIRD_SERVICE].join(', ')}`,
    );
  }

  async onModuleDestroy() {
    await Promise.all(Object.values(this.clients).map((client) => client.close() as Promise<void>));
  }

  emit<TResult = unknown, TInput = unknown>(pattern: string, message: TInput): Promise<TResult> {
    const client = this.clients[resolveRmqTarget(pattern)];
    const { record, headers } = withTraceHeaders(
      withRpcSignature(withIdentitySeal(message, pattern), pattern),
    );
    this.logger.log(
      `[EMIT] ${pattern} correlationId=${headers[CORRELATION_ID_HEADER]} traceId=${headers[TRACE_ID_HEADER]}`,
    );
    return firstValueFrom(client.emit<TResult, RmqRecord<TInput>>(pattern, record), {
      defaultValue: undefined as TResult,
    });
  }

  /**
   * Request-reply with per-attempt timeout and exponential backoff. Rethrows whatever the
   * responder's `RpcExceptionFilter` produced as an `HttpException` with the original status,
   * so callers see the same error shape a local call would throw.
   * @param timeoutMs Timeout per attempt in milliseconds (default: 10000ms)
   * @param maxRetries Maximum number of retries (default: 2, total 3 attempts)
   */
  async send<TResponse, TRequest>(
    pattern: string,
    message: TRequest,
    timeoutMs?: number,
    maxRetries: number = 2,
  ): Promise<TResponse> {
    const client = this.clients[resolveRmqTarget(pattern)];
    const seal = () => withRpcSignature(withIdentitySeal(message, pattern), pattern);
    // First seal outside the loop, so a missing RPC key fails at once instead of retrying.
    const { record: firstRecord, headers } = withTraceHeaders(seal());
    const correlationId = headers[CORRELATION_ID_HEADER];
    const traceId = headers[TRACE_ID_HEADER];
    const totalStartTime = Date.now();
    const finalTimeoutMs = timeoutMs ?? 10000;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const attemptStartTime = Date.now();
      // third-service honours each rpcSig / identity seal once (replay guard), so a retry that
      // reused the first attempt's signature would get 403. Re-seal every retry; the backoff
      // below guarantees a new timestamp. Same trace headers, so it stays one logical call.
      const record = attempt === 1 ? firstRecord : new RmqRecord<TRequest>(seal(), { headers });

      this.logger.log(
        `[SEND-START] ${pattern} attempt=${attempt}/${maxRetries + 1} correlationId=${correlationId} traceId=${traceId} timeoutMs=${finalTimeoutMs}`,
      );

      try {
        const response = await firstValueFrom(
          client
            .send<TResponse, RmqRecord<TRequest>>(pattern, record)
            .pipe(timeout({ each: finalTimeoutMs })),
        );

        this.logger.log(
          `[SEND-SUCCESS] ${pattern} correlationId=${correlationId} traceId=${traceId} attempt=${attempt} totalDuration=${Date.now() - totalStartTime}ms`,
        );
        return response;
      } catch (error: unknown) {
        const attemptDuration = Date.now() - attemptStartTime;
        const totalDuration = Date.now() - totalStartTime;
        const isTimeout = error instanceof Error && error.name === 'TimeoutError';
        const errorMessage = redactConnectionSecrets(
          error instanceof Error ? error.message : JSON.stringify(error),
        );

        this.logger.warn(
          `[SEND-ATTEMPT-FAILED] ${pattern} correlationId=${correlationId} traceId=${traceId} attempt=${attempt} attemptDuration=${attemptDuration}ms totalDuration=${totalDuration}ms isTimeout=${isTimeout} error=${errorMessage}`,
        );

        if (
          attempt === maxRetries + 1 ||
          isRpcBusinessError(error) ||
          isRepeatUnsafe(pattern, isTimeout)
        ) {
          const payload = toRpcErrorPayload(error);
          this.logger.error(
            `[SEND-FAILED] ${pattern} correlationId=${correlationId} traceId=${traceId} attempts=${attempt} totalDuration=${totalDuration}ms error=${redactConnectionSecrets(
              String(
                payload.detail ??
                  (Array.isArray(payload.message) ? payload.message.join(', ') : payload.message),
              ),
            )}`,
          );

          throw new HttpException(
            {
              message: payload.message,
              errors: payload.errors,
              serviceName: payload.serviceName,
              isTimeout,
              duration: totalDuration,
              attempts: attempt,
            },
            isTimeout
              ? HttpStatus.GATEWAY_TIMEOUT
              : (payload.statusCode ?? HttpStatus.INTERNAL_SERVER_ERROR),
          );
        }

        const backoffMs = Math.min(100 * Math.pow(2, attempt - 1), 5000);
        this.logger.log(
          `[SEND-RETRY] ${pattern} correlationId=${correlationId} traceId=${traceId} attempt=${attempt}/${maxRetries + 1} backoffMs=${backoffMs}`,
        );
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    throw new HttpException(
      'Message queue request failed unexpectedly',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
}
