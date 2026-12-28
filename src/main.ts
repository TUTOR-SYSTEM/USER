// Must load env vars before any other import — `AppModule` transitively imports
// `rmq.constants.ts`, which reads `process.env.RABBITMQ_URL` at module top-level
// (evaluated during this static import chain, before `ConfigModule.forRoot()` ever
// runs inside `NestFactory.create()` below). Without this, RmqProducer's ClientProxy
// silently falls back to `amqp://guest:guest@localhost:5672` instead of the real URL.
import 'dotenv/config';
import { rabbitMqUrlOrLocalDefault } from './features/rabbitmq/rmq-url';
import { Logger } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ResponseInterceptor } from '@packages/interceptor/response.interceptor';
import { ErrorInterceptor } from '@packages/interceptor';
import { HttpExceptionFilter, RpcExceptionFilter } from '@packages/filters';
import { TraceContextInterceptor } from '@packages/interceptor';
import { MicroserviceOptions } from '@nestjs/microservices';
import { RmqProducer } from './features/rabbitmq/rmq.producer';
import { RmqAckInterceptor } from './features/rabbitmq/rmq-ack.interceptor';
import { RmqListenerState } from './features/rabbitmq/rmq-listener-state';
import { RpcActorBindingInterceptor } from './features/rabbitmq/rpc-actor-binding.interceptor';
import { RpcActorReplayInterceptor } from './features/rabbitmq/rpc-actor-replay.interceptor';
import { RpcMustChangePasswordInterceptor } from './features/rabbitmq/rpc-must-change-password.interceptor';
import { PrismaService } from './database/database.module';
import { assertRpcKeys } from '@packages/helpers/rpc-keys.helper';
import { rmqServer } from './features/rabbitmq/rmq-exchange';

/** Accepts comma-separated origins and the older JSON-ish `['a','b']` value. */
function resolveCorsOrigins(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const unwrapped = trimmed.startsWith('[') ? trimmed.slice(1, -1) : trimmed;
  return unwrapped
    .split(',')
    .map((origin) => origin.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

async function bootstrap() {
  // Without a key every RPC actor is unverifiable and every user-acting call is refused. Each pair
  // key must be at least 32 characters (F-27); a short key makes the HMAC guessable.
  assertRpcKeys('user');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log', 'debug', 'verbose'],
  });
  app.enableShutdownHooks();
  // Behind a proxy (Railway, a load balancer) `req.ip` is the proxy's address, so every client would
  // share one login-lockout bucket. TRUST_PROXY = number of proxy hops in front of this service.
  // Unset keeps the old behaviour; never trust more hops than really exist (X-Forwarded-For is spoofable).
  const trustProxyHops = Number(process.env.TRUST_PROXY);
  if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }

  const rmqProducer = app.get(RmqProducer);

  // `deferInitialization: true` is required: by default `connectMicroservice()` synchronously
  // calls `registerListeners()` before returning, which binds every @MessagePattern handler to
  // whatever global filters exist *at that moment* (none) — a `useGlobalFilters()` call after
  // that point is silently too late (Nest logs "Cannot apply global exception filters:
  // registration must occur before initialization" and the base `BaseRpcExceptionFilter`
  // fallback keeps handling errors instead). Deferring means listener registration happens
  // inside `startAllMicroservices()` → `listen()`, after our filter is already in place.
  const rmqMicroservice = app.connectMicroservice<MicroserviceOptions>(
    rmqServer(
      {
        urls: [rabbitMqUrlOrLocalDefault()],
        queue: process.env.USER_QUEUE ?? 'user_queue',
        queueOptions: { durable: true },
        noAck: false,
        prefetchCount: 10,
      },
      ['gateway', 'tutor'],
    ),
    { deferInitialization: true },
  );
  // Global for this microservice only — every @MessagePattern handler gets it for free, no
  // per-controller @UseFilters(RpcExceptionFilter) needed. Kept off the HTTP `app` global
  // filters (RpcExceptionFilter expects an RPC context, not an Express Response).
  rmqMicroservice.useGlobalFilters(new RpcExceptionFilter());
  // Opens the correlationId/traceId/serviceName RequestContext for every @MessagePattern
  // handler — see [[rmq-rpc-plumbing]] memory.
  // The replay guard runs after the trace context is open, so its rejections are traced too (#5).
  rmqMicroservice.useGlobalInterceptors(
    // Outermost: acks whatever the outcome.
    new RmqAckInterceptor(),
    new TraceContextInterceptor(),
    // Binding first: a tampered envelope is refused before it can burn the genuine signature.
    new RpcActorBindingInterceptor(),
    new RpcActorReplayInterceptor(rmqProducer),
    new RpcMustChangePasswordInterceptor(app.get(PrismaService)),
  );
  // Only the configured browser origins may call this service cross-origin. No wildcard: with
  // credentials enabled, reflecting every origin would let any site read authenticated responses.
  const corsOrigins = resolveCorsOrigins(
    // `||`, not `??`: compose sets the variable to '' when it is not configured.
    process.env.CORS_ALLOWED_ORIGINS?.trim() || process.env.CORS_ORIGIN?.trim() || '',
  );
  app.enableCors({ origin: corsOrigins.length > 0 ? corsOrigins : false, credentials: true });
  // Standard security headers (no MIME sniffing, frame denial, HSTS, no X-Powered-By, ...). CSP is
  // left off: this service answers JSON, and the default policy would block the Swagger UI scripts.
  app.use(helmet({ contentSecurityPolicy: false }));
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
  app.useGlobalInterceptors(new ErrorInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  // The API docs list every route and its schema: open in development, opt-in elsewhere.
  const docsEnabled =
    ['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
    process.env.SWAGGER_ENABLED === 'true';
  const config = new DocumentBuilder()
    .setTitle('User Service API')
    .setDescription('API documentation for the tutoring platform identity/user service')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Enter JWT access token',
      },
      'access-token',
    )
    .addTag('Users')
    .addTag('Auth')
    .addTag('Students')
    .addTag('Admin')
    .addTag('Health')
    .build();
  if (docsEnabled) {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api-docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  // `??` does not fall back on an empty string, and dotenv loads `PORT=` (blank) as ''.
  // Treat blank as the default and refuse anything that is not a valid TCP port.
  const rawPort = process.env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 4001;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer between 0 and 65535, got "${rawPort}"`);
  }
  await app.listen(port);
  Logger.log(`[USER] listening on port ${port}`, 'Bootstrap');

  // The HTTP API must stay available even when RabbitMQ is down. Start the listener in the
  // background after `listen()`; a connection failure is logged instead of aborting bootstrap.
  void app
    .startAllMicroservices()
    .then(() => {
      RmqListenerState.bound = true;
      Logger.log(
        `[USER] RabbitMQ listener bound (queue "${process.env.USER_QUEUE ?? 'user_queue'}")`,
        'Bootstrap',
      );
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      Logger.error(`[USER] RabbitMQ listener failed to start: ${message}`, stack, 'Bootstrap');
    });
}
void bootstrap();
