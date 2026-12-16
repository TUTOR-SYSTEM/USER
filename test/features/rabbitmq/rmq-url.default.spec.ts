import { rabbitMqUrlOrLocalDefault } from '../../../src/features/rabbitmq/rmq-url';

describe('rabbitMqUrlOrLocalDefault', () => {
  it('uses RABBITMQ_URL when set', () => {
    expect(rabbitMqUrlOrLocalDefault({ RABBITMQ_URL: 'amqp://u:p@mq:5672' })).toBe(
      'amqp://u:p@mq:5672',
    );
  });

  it('falls back to the local broker outside production', () => {
    expect(rabbitMqUrlOrLocalDefault({ NODE_ENV: 'development' })).toBe(
      'amqp://guest:guest@localhost:5672',
    );
  });

  it('fails in production when no broker is configured', () => {
    expect(() => rabbitMqUrlOrLocalDefault({ NODE_ENV: 'production' })).toThrow(
      'RABBITMQ_URL (or RABBITMQ_HOST) must be set in production',
    );
  });
});
