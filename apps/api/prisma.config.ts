import { defineConfig } from 'prisma/config';
import { loadEnv } from './src/load-env.js';

loadEnv();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not Prisma's env(): it throws when unset, and `prisma generate` needs no database.
  datasource: { url: process.env.DATABASE_URL },
});
