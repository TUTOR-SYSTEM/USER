import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const {
  POSTGRES_HOST = '127.0.0.1',
  POSTGRES_PORT = '5432',
  POSTGRES_DB = 'backends_db',
  POSTGRES_USER = 'postgres',
  POSTGRES_PASSWORD,
} = process.env;

// B4: `prisma generate` (run by postinstall) never connects, so it must not need the password.
// Only commands that talk to the database require POSTGRES_PASSWORD.
const isGenerate = process.argv.includes('generate');
// Same precedence as the app: DATABASE_URL first, so both always talk to the same database.
const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl && !POSTGRES_PASSWORD && !isGenerate) {
  throw new Error('POSTGRES_PASSWORD is required');
}

const url = databaseUrl || `postgresql://${encodeURIComponent(POSTGRES_USER)}:${encodeURIComponent(
  POSTGRES_PASSWORD ?? '',
)}@${POSTGRES_HOST}:${POSTGRES_PORT}/${encodeURIComponent(POSTGRES_DB)}`;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url,
  },
});
