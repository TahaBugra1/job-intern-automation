import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { resetDatabase } from './support/reset-database.js';

// @prisma/adapter-pg drops the UTC offset of timestamptz values both when it writes and
// when it reads. In one session the two errors cancel out, so these tests also look at
// the stored value and read it from a session in the other time zone.
const CHECKED_AT = new Date('2026-01-15T09:30:00.123Z');

function clientIn(timeZone: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      options: `-c timezone=${timeZone}`,
    }),
  });
}

describe.each([
  { timeZone: 'UTC', otherTimeZone: 'Europe/Istanbul' },
  { timeZone: 'Europe/Istanbul', otherTimeZone: 'UTC' },
])('dates written in a $timeZone session', ({ timeZone, otherTimeZone }) => {
  const prisma = clientIn(timeZone);
  const otherSession = clientIn(otherTimeZone);

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.company.create({
      data: {
        name: 'Örnek Yazılım',
        sector: 'Yazılım',
        sourceRecords: {
          create: {
            source: 'source-a',
            externalRecordId: 'r-1',
            url: 'https://kaynak.example/kayit',
            checkedAt: CHECKED_AT,
            raw: {},
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await otherSession.$disconnect();
  });

  it('are stored as UTC', async () => {
    const [row] = await prisma.$queryRaw<unknown[]>`
      SELECT current_setting('TimeZone') AS "timeZone", "checkedAt"::text AS stored
      FROM "SourceRecord"`;

    expect(row).toEqual({ timeZone, stored: '2026-01-15 09:30:00.123' });
  });

  it('are read as the same instant in both time zones', async () => {
    const own = await prisma.sourceRecord.findFirstOrThrow();
    const other = await otherSession.sourceRecord.findFirstOrThrow();

    expect(own.checkedAt).toEqual(CHECKED_AT);
    expect(other.checkedAt).toEqual(CHECKED_AT);
  });

  it('default to the current instant', async () => {
    const { id: sourceRecordPk, companyId } =
      await prisma.sourceRecord.findFirstOrThrow();

    const before = Date.now();
    const { id: campaignId } = await prisma.campaign.create({
      data: { name: 'Staj', cities: [], sectors: [], conditions: [] },
    });
    await prisma.sourceRecordIdentityConflict.createMany({
      data: [{ sourceRecordPk, incomingScheme: 's', incomingValue: '1' }],
    });
    await prisma.campaignResult.createMany({
      data: [
        {
          campaignId,
          companyId,
          matchReasons: [],
          unknownConditions: [],
          verificationRequired: false,
        },
      ],
    });
    await prisma.assessment.createMany({
      data: [
        {
          campaignId,
          companyId,
          decision: 'undecided',
          evidenceUrl: 'https://www.ornek.example/',
          note: 'Site açılmadı.',
        },
      ],
    });
    const after = Date.now();

    const campaign = await otherSession.campaign.findFirstOrThrow();
    const conflict =
      await otherSession.sourceRecordIdentityConflict.findFirstOrThrow();
    const result = await otherSession.campaignResult.findFirstOrThrow();
    const assessment = await otherSession.assessment.findFirstOrThrow();
    for (const date of [
      campaign.createdAt,
      conflict.detectedAt,
      result.createdAt,
      assessment.reviewedAt,
    ]) {
      expect(date.getTime()).toBeGreaterThanOrEqual(before);
      expect(date.getTime()).toBeLessThanOrEqual(after);
    }
  });
});
