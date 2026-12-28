import { Logger } from '@nestjs/common';
import {
  ClientRMQ,
  type ClientProviderOptions,
  type MicroserviceOptions,
  type RmqOptions,
  ServerRMQ,
  Transport,
} from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';

/**
 * Per-target exchanges (report TS-01). RabbitMQ checks write permission on the exchange, so a
 * publish through the default exchange can reach any queue. With `RMQ_EXCHANGES=true` requests go
 * to `rpc.<target>` and replies to `rpc.reply.<caller>`, and no service needs `amq.default`.
 * The exchanges, work queues and bindings are created by docker/rabbitmq/init-acl.mjs.
 * Off (local dev with an admin account), Nest's default-exchange transport is used.
 *
 * Keep this file identical in gateway, user, tutor and third.
 */
export type RmqServiceName = 'gateway' | 'user' | 'tutor' | 'third';

type Options = NonNullable<RmqOptions['options']>;

/** The part of the amqp-connection-manager channel wrapper used to reroute publishes. */
interface Publisher {
  sendToQueue(queue: string, content: Buffer, options?: object, done?: Done): Promise<boolean>;
  publish(
    exchange: string,
    routingKey: string,
    content: Buffer,
    options?: object,
    done?: Done,
  ): Promise<boolean>;
}

type Done = (error: unknown) => void;

interface ReplyChannel {
  assertQueue(queue: string, options: object): Promise<unknown>;
  bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown>;
}

const logger = new Logger('RmqExchange');

export const rmqExchangesEnabled = (): boolean => process.env.RMQ_EXCHANGES === 'true';

/** `third_queue` -> `rpc.third`. */
export const requestExchange = (queue: string): string => `rpc.${queue.replace(/_queue$/, '')}`;

/** One reply exchange per caller, so a service can only bind reply queues to its own. */
export const replyExchange = (service: string): string => `rpc.reply.${service}`;

/**
 * The reply exchange for `replyTo` (`reply.<caller>.<uuid>`), or `undefined` for anything else.
 * `replyTo` is chosen by the publisher: an unknown one must not reach the broker, which would
 * close the channel.
 */
export function replyExchangeFor(
  replyTo: string,
  callers: readonly RmqServiceName[],
): string | undefined {
  const caller = /^reply\.([a-z]+)\./.exec(replyTo)?.[1];
  return callers.some((name) => name === caller) ? replyExchange(caller!) : undefined;
}

function publishThroughExchange(
  target: unknown,
  exchangeFor: (queue: string) => string | undefined,
): void {
  const channel = target as Publisher;
  channel.sendToQueue = (queue, content, options, done) => {
    const exchange = exchangeFor(queue);
    if (!exchange) {
      logger.warn('Dropped a message with no exchange for its destination');
      done?.(null);
      return Promise.resolve(false);
    }
    return channel.publish(exchange, queue, content, options, done);
  };
}

/** Publishes requests to the target's exchange and reads replies from its own exclusive queue. */
export class ExchangeClientRMQ extends ClientRMQ {
  override createChannel(): Promise<void> {
    const ready = super.createChannel();
    const exchange = requestExchange(this.queue);
    publishThroughExchange(this.channel, () => exchange);
    // A failed setup is emitted as `error`; unhandled it would stop the process.
    (this.channel as unknown as { on?: (e: string, cb: (err: Error) => void) => void }).on?.(
      'error',
      (error) => logger.error(`RabbitMQ channel error: ${error.message}`),
    );
    return ready;
  }

  override async consumeChannel(channel: Parameters<ClientRMQ['consumeChannel']>[0]) {
    const reply = channel as unknown as ReplyChannel;
    const service = this.replyQueue.split('.')[1];
    // A new name on every channel setup: after a half-open drop the broker can still hold the old
    // exclusive queue (405 RESOURCE_LOCKED).
    this.replyQueue = `reply.${service}.${randomUUID()}`;
    await reply.assertQueue(this.replyQueue, {
      exclusive: true,
      autoDelete: true,
      durable: false,
    });
    await reply.bindQueue(this.replyQueue, replyExchange(service), this.replyQueue);
    await super.consumeChannel(channel);
  }
}

/** Publishes replies to the caller's reply exchange. */
export class ExchangeReplyServerRMQ extends ServerRMQ {
  constructor(
    options: Options,
    private readonly callers: readonly RmqServiceName[],
  ) {
    super(options);
  }

  override setupChannel(
    channel: Parameters<ServerRMQ['setupChannel']>[0],
    callback: Parameters<ServerRMQ['setupChannel']>[1],
  ) {
    publishThroughExchange(this.channel, (replyTo) => replyExchangeFor(replyTo, this.callers));
    return super.setupChannel(channel, callback);
  }
}

/** `ClientsModule.register` entry for calls from `service` to the queue in `options`. */
export function rmqClientProvider(
  name: string,
  service: RmqServiceName,
  options: Options,
): ClientProviderOptions {
  if (!rmqExchangesEnabled()) return { name, transport: Transport.RMQ, options };
  return {
    name,
    customClass: ExchangeClientRMQ,
    // noAssert: the target queue already exists, and this account may not declare it.
    options: { ...options, noAssert: true, replyQueue: `reply.${service}.${randomUUID()}` },
  };
}

/** `connectMicroservice` argument for a listener that answers `callers`. */
export function rmqServer(
  options: Options,
  callers: readonly RmqServiceName[],
): MicroserviceOptions {
  if (!rmqExchangesEnabled()) return { transport: Transport.RMQ, options };
  return { strategy: new ExchangeReplyServerRMQ(options, callers) };
}
