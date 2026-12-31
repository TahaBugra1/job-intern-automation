import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { TEST_DATABASE } from './test-database.js';

// Asks the live connection, so a wrong URL cannot delete development data.
export async function assertTestDatabase(prisma: PrismaClient): Promise<void> {
  const [{ name }] = await prisma.$queryRaw<{ name: string }[]>`
    SELECT current_database()::text AS name`;
  if (name !== TEST_DATABASE) {
    throw new Error(`Refusing to delete data in "${name}".`);
  }
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await assertTestDatabase(prisma);
  // Every other table references one of the first two.
  await prisma.$executeRaw`
    TRUNCATE "Company", "Campaign", "SourceImport" CASCADE`;
}
