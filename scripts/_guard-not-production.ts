// Seed scripts create accounts: never allow them against production.
if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to run a seed script with NODE_ENV=production');
}

// NODE_ENV says nothing about which database the URL points at.
const databaseUrl = process.env.DATABASE_URL?.trim();
const databaseHost = databaseUrl
  ? new URL(databaseUrl).hostname
  : process.env.POSTGRES_HOST?.trim() || 'localhost';
if (
  !['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(databaseHost) &&
  process.env.ALLOW_REMOTE_SEED !== 'true'
) {
  throw new Error(`Refusing to seed ${databaseHost}: set ALLOW_REMOTE_SEED=true if it is not production`);
}
