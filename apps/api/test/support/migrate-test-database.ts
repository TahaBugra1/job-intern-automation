import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { assertTestDatabase } from './reset-database.js';
import { resolveTestDatabaseUrl } from './test-database.js';

const prismaCli = createRequire(import.meta.url).resolve(
  'prisma/build/index.js',
);

export default async function migrateTestDatabase(): Promise<void> {
  const url = resolveTestDatabaseUrl(process.env);
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  try {
    await assertTestDatabase(prisma);
    // Start empty: a migration renamed after it ran here would block every later run.
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS public CASCADE`;
    await prisma.$executeRaw`CREATE SCHEMA public`;
  } finally {
    await prisma.$disconnect();
  }
  // Piped output stays quiet on success and becomes the error message on failure.
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}
