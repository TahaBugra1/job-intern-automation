import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppModule } from '../src/app.module.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma.service.js';
import migrateTestDatabase from './support/migrate-test-database.js';
import { resetDatabase } from './support/reset-database.js';

function testRoleClient(database: string): PrismaClient {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = database;
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
}

describe('test database isolation', () => {
  it('connects the app to the test database', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = await moduleRef.createNestApplication().init();

    const rows = await app.get(PrismaService)
      .$queryRaw`SELECT current_database()::text AS name`;
    await app.close();

    expect(rows).toEqual([{ name: 'basvuru_test' }]);
  });

  it('gives the test role no access to the development database', async () => {
    const prisma = testRoleClient('basvuru');

    await expect(prisma.$queryRaw`SELECT 1`).rejects.toThrow(/denied/);

    await prisma.$disconnect();
  });

  it('refuses to reset any other database', async () => {
    const prisma = testRoleClient('postgres');

    await expect(resetDatabase(prisma)).rejects.toThrow(
      /Refusing to delete data in "postgres"/,
    );

    await prisma.$disconnect();
  });
});

describe('test database setup', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rebuilds the database when an applied migration was renamed', async () => {
    const prisma = new PrismaService();
    await prisma.$executeRaw`
      UPDATE "_prisma_migrations" SET migration_name = 'old_name'`;
    // As in the global setup, where DATABASE_URL never names the test database.
    vi.stubEnv('DATABASE_URL', undefined);

    await migrateTestDatabase();

    const oldRows = await prisma.$queryRaw`
      SELECT 1 FROM "_prisma_migrations" WHERE migration_name = 'old_name'`;
    await prisma.$disconnect();
    expect(oldRows).toEqual([]);
  }, 30_000);
});

describe('application startup', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fails when the database is unreachable', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://u:p@127.0.0.1:1/basvuru_test');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    await expect(moduleRef.createNestApplication().init()).rejects.toThrow(
      /Can't reach database server/,
    );
  });
});

describe('Prisma with PostgreSQL', () => {
  const LOCK_KEY = 4242;
  const prisma = new PrismaService();

  beforeEach(() => resetDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  it('returns arrays, JSON and dates as they were written', async () => {
    const conditions = [
      { key: 'engineerCount', operator: 'gte', value: 10, required: true },
    ];
    const checkedAt = new Date('2026-01-15T09:30:00.123Z');

    const campaign = await prisma.campaign.create({
      data: {
        name: 'Uzun dönem staj',
        cities: ['İstanbul', 'Ankara'],
        sectors: ['Yazılım'],
        conditions,
      },
    });
    const company = await prisma.company.create({
      data: {
        name: 'Örnek Yazılım',
        sector: 'Yazılım',
        sourceRecords: {
          create: {
            source: 'source-a',
            externalRecordId: 'r-1',
            url: 'https://kaynak.example/kayit',
            checkedAt,
            raw: { engineerCount: null },
          },
        },
      },
    });

    expect(
      await prisma.campaign.findUnique({ where: { id: campaign.id } }),
    ).toMatchObject({ cities: ['İstanbul', 'Ankara'], conditions });
    expect(
      await prisma.sourceRecord.findMany({ where: { companyId: company.id } }),
    ).toMatchObject([{ checkedAt, raw: { engineerCount: null } }]);
  });

  it('holds an advisory lock until the transaction ends', async () => {
    const tryLock = async () => {
      const [row] = await prisma.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS locked`;
      return row.locked;
    };

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})::text`;

      expect(await tryLock()).toBe(false);
    });

    expect(await tryLock()).toBe(true);
  });

  it('serializes read-then-insert transactions behind the lock', async () => {
    const identifier = {
      identifierScheme: 'sample-registry',
      identifierValue: '1001',
    };
    const findOrCreate = () =>
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})::text`;
        if (await tx.company.findFirst({ where: identifier })) return 'found';
        await tx.company.create({
          data: { name: 'Örnek Yazılım', sector: 'Yazılım', ...identifier },
        });
        return 'created';
      });

    const outcomes = await Promise.all(Array.from({ length: 5 }, findOrCreate));

    expect(outcomes.sort()).toEqual([
      'created',
      'found',
      'found',
      'found',
      'found',
    ]);
  });
});
