import { PrismaService } from '../src/prisma.service.js';
import { resetDatabase } from './support/reset-database.js';

const UNIQUE_VIOLATION = { code: 'P2002' };
const FOREIGN_KEY_VIOLATION = { code: 'P2003' };

describe('database schema', () => {
  const prisma = new PrismaService();

  beforeEach(() => resetDatabase(prisma));
  afterAll(() => prisma.$disconnect());

  const createCompany = (identifierScheme?: string, identifierValue?: string) =>
    prisma.company.create({
      data: {
        name: 'Örnek Yazılım',
        sector: 'Yazılım',
        identifierScheme,
        identifierValue,
      },
    });

  const createSourceRecord = (
    companyId: string,
    source: string,
    externalRecordId: string,
  ) =>
    prisma.sourceRecord.create({
      data: {
        companyId,
        source,
        externalRecordId,
        url: 'https://kaynak.example/kayit',
        checkedAt: new Date('2026-01-15T09:30:00.000Z'),
        raw: {},
      },
    });

  const createCampaign = () =>
    prisma.campaign.create({
      data: {
        name: 'Uzun dönem staj',
        cities: ['İstanbul', 'Ankara'],
        sectors: ['Yazılım'],
        conditions: [],
      },
    });

  const addResult = (campaignId: string, companyId: string) =>
    prisma.campaignResult.createMany({
      data: [
        {
          campaignId,
          companyId,
          matchReasons: [],
          unknownConditions: [],
          verificationRequired: false,
        },
      ],
      skipDuplicates: true,
    });

  const addToShortlist = (campaignId: string, companyId: string) =>
    prisma.shortlistItem.createMany({
      data: [{ campaignId, companyId }],
      skipDuplicates: true,
    });

  describe('Company', () => {
    it('rejects a second company with the same identifier', async () => {
      await createCompany('sample-registry', '1001');

      await expect(
        createCompany('sample-registry', '1001'),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('accepts the same identifier value under another scheme', async () => {
      await createCompany('sample-registry', '1001');
      await createCompany('other-registry', '1001');

      expect(await prisma.company.count()).toBe(2);
    });

    it('accepts several companies without an identifier', async () => {
      await createCompany();
      await createCompany();

      expect(await prisma.company.count()).toBe(2);
    });
  });

  describe('Office', () => {
    const addOffice = (companyId: string, officeKey: string) =>
      prisma.office.createMany({
        data: [{ companyId, city: 'İstanbul', officeKey }],
        skipDuplicates: true,
      });

    it('skips an office key the company already has', async () => {
      const { id } = await createCompany();

      expect(await addOffice(id, 'istanbul|')).toEqual({ count: 1 });
      expect(await addOffice(id, 'istanbul|')).toEqual({ count: 0 });
      expect(await addOffice(id, 'ankara|')).toEqual({ count: 1 });
    });

    it('accepts the same office key for another company', async () => {
      const first = await createCompany();
      const second = await createCompany();

      await addOffice(first.id, 'istanbul|');

      expect(await addOffice(second.id, 'istanbul|')).toEqual({ count: 1 });
    });
  });

  describe('SourceRecord', () => {
    it('rejects a repeated external id within one source', async () => {
      const { id } = await createCompany();
      await createSourceRecord(id, 'source-a', 'r-1');

      await expect(
        createSourceRecord(id, 'source-a', 'r-1'),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    });

    it('accepts the same external id from another source', async () => {
      const { id } = await createCompany();
      await createSourceRecord(id, 'source-a', 'r-1');
      await createSourceRecord(id, 'source-b', 'r-1');

      expect(await prisma.sourceRecord.count()).toBe(2);
    });
  });

  describe('SourceRecordIdentityConflict', () => {
    const addConflict = (sourceRecordPk: string, incomingValue: string) =>
      prisma.sourceRecordIdentityConflict.createMany({
        data: [
          { sourceRecordPk, incomingScheme: 'sample-registry', incomingValue },
        ],
        skipDuplicates: true,
      });

    it('stores each distinct incoming identifier once', async () => {
      const company = await createCompany('sample-registry', '1001');
      const record = await createSourceRecord(company.id, 'source-a', 'r-1');

      expect(await addConflict(record.id, '1002')).toEqual({ count: 1 });
      expect(await addConflict(record.id, '1002')).toEqual({ count: 0 });
      expect(await addConflict(record.id, '1003')).toEqual({ count: 1 });
    });

    it('references the internal record id, not the external one', async () => {
      const { id } = await createCompany();
      const record = await createSourceRecord(id, 'source-a', 'r-1');

      await expect(
        addConflict(record.externalRecordId, '1002'),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });

    it('is deleted together with its source record', async () => {
      const { id } = await createCompany();
      const record = await createSourceRecord(id, 'source-a', 'r-1');
      await addConflict(record.id, '1002');

      await prisma.sourceRecord.delete({ where: { id: record.id } });

      expect(await prisma.sourceRecordIdentityConflict.count()).toBe(0);
    });
  });

  describe('Campaign', () => {
    it('limits a search to 25 new companies by default', async () => {
      expect((await createCampaign()).resultLimit).toBe(25);
    });
  });

  describe('CampaignResult', () => {
    it('keeps one result per company in each campaign', async () => {
      const company = await createCompany();
      const first = await createCampaign();
      const second = await createCampaign();

      expect(await addResult(first.id, company.id)).toEqual({ count: 1 });
      expect(await addResult(first.id, company.id)).toEqual({ count: 0 });
      expect(await addResult(second.id, company.id)).toEqual({ count: 1 });
    });
  });

  describe('ShortlistItem', () => {
    it('rejects a company that is only a result of another campaign', async () => {
      const company = await createCompany();
      const first = await createCampaign();
      const second = await createCampaign();
      await addResult(first.id, company.id);

      await expect(addToShortlist(second.id, company.id)).rejects.toMatchObject(
        FOREIGN_KEY_VIOLATION,
      );
    });

    it('lists a company once per campaign', async () => {
      const company = await createCompany();
      const campaign = await createCampaign();
      await addResult(campaign.id, company.id);

      expect(await addToShortlist(campaign.id, company.id)).toEqual({
        count: 1,
      });
      expect(await addToShortlist(campaign.id, company.id)).toEqual({
        count: 0,
      });
    });
  });

  describe('Assessment', () => {
    it('rejects a company that is only a result of another campaign', async () => {
      const company = await createCompany();
      const first = await createCampaign();
      const second = await createCampaign();
      await addResult(first.id, company.id);

      await expect(
        prisma.assessment.createMany({
          data: [
            {
              campaignId: second.id,
              companyId: company.id,
              decision: 'undecided',
              evidenceUrl: 'https://www.ornek.example/',
              note: 'Site açılmadı.',
            },
          ],
        }),
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    });
  });
});
