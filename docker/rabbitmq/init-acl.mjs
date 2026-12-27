// RabbitMQ ACL bootstrap. The same file is kept identical in tutor, gateway, user and third
// (docker/rabbitmq/init-acl.mjs). Creates one broker user per service and grants it only what that
// service uses:
// It also creates the topology the services publish through (rmq-exchange.ts, report TS-01):
//   rpc.<target>       requests to <target>_queue
//   rpc.reply.<caller> replies to the caller's exclusive queue reply.<caller>.<uuid>
// RabbitMQ checks write permission on the exchange, so no service may write to amq.default (which
// reaches every queue). The services must run with RMQ_EXCHANGES=true.
// Idempotent: re-running resets each service user's password and permissions from the environment.
// Runs once after the broker is healthy (compose service "rabbitmq-acl"), through the management API.

const env = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} must be set`);
  return value;
};

const MGMT = (process.env.RABBITMQ_MGMT_URL ?? 'http://rabbitmq:15672').replace(/\/$/, '');
const ADMIN =
  'Basic ' + Buffer.from(`${env('RABBITMQ_USER')}:${env('RABBITMQ_PASSWORD')}`).toString('base64');

const TARGETS = ['user', 'tutor', 'third'];

const exact = (...names) => `^(${names.join('|')})$`.replaceAll('.', '\\.').replaceAll('\\.*', '.*');
// A caller declares, binds and consumes its own reply queues.
const replyQueues = (service) => `reply.${service}..*`;

const SERVICES = [
  {
    user: 'gateway_svc',
    passwordEnv: 'RABBITMQ_GATEWAY_PASSWORD',
    configure: exact(replyQueues('gateway')),
    write: exact('rpc.user', 'rpc.tutor', 'rpc.third', replyQueues('gateway')),
    read: exact('rpc.reply.gateway', replyQueues('gateway')),
  },
  {
    user: 'user_svc',
    passwordEnv: 'RABBITMQ_USER_SERVICE_PASSWORD',
    configure: exact('user_queue', replyQueues('user')),
    write: exact('rpc.third', 'rpc.reply.gateway', 'rpc.reply.tutor', replyQueues('user')),
    read: exact('user_queue', 'rpc.reply.user', replyQueues('user')),
  },
  {
    user: 'tutor_svc',
    passwordEnv: 'RABBITMQ_TUTOR_PASSWORD',
    configure: exact('tutor_queue', replyQueues('tutor')),
    write: exact('rpc.user', 'rpc.third', 'rpc.reply.gateway', replyQueues('tutor')),
    read: exact('tutor_queue', 'rpc.reply.tutor', replyQueues('tutor')),
  },
  {
    user: 'third_svc',
    passwordEnv: 'RABBITMQ_THIRD_PASSWORD',
    // third declares its dead-letter exchange and DLQ and binds them (rmq-dead-letter.helper.ts).
    // Binding needs write on the queue and read on the exchange.
    configure: exact('third_queue', 'third_queue.dlx', 'third_queue.dlq'),
    write: exact('rpc.reply.gateway', 'rpc.reply.user', 'rpc.reply.tutor', 'third_queue.dlq'),
    read: exact('third_queue', 'third_queue.dlx'),
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, path, body) {
  const res = await fetch(MGMT + path, {
    method,
    headers: { authorization: ADMIN, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${await res.text()}`);
}

async function waitForBroker() {
  for (let attempt = 1; attempt <= 60; attempt++) {
    try {
      await call('GET', '/api/whoami');
      return;
    } catch (error) {
      if (attempt === 60) throw error;
      await sleep(2000);
    }
  }
}

await waitForBroker();
const exchange = (name) =>
  call('PUT', `/api/exchanges/%2F/${name}`, { type: 'direct', durable: true });
for (const service of ['gateway', ...TARGETS]) await exchange(`rpc.reply.${service}`);
for (const target of TARGETS) {
  const queue = `${target}_queue`;
  await exchange(`rpc.${target}`);
  // Same arguments as the services declare (durable only), or their assert would fail.
  await call('PUT', `/api/queues/%2F/${queue}`, { durable: true });
  await call('POST', `/api/bindings/%2F/e/rpc.${target}/q/${queue}`, { routing_key: queue });
}
for (const svc of SERVICES) {
  const password = env(svc.passwordEnv);
  await call('PUT', `/api/users/${svc.user}`, { password, tags: '' });
  await call('PUT', `/api/permissions/%2F/${svc.user}`, {
    configure: svc.configure,
    write: svc.write,
    read: svc.read,
  });
  console.log(`rabbitmq-acl: ${svc.user} granted`);
}
