import { randomUUID } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma.service.js';
import type { SearchService } from '../src/search.service.js';
import { resetDatabase } from './support/reset-database.js';

type ResultsResponse = Awaited<ReturnType<SearchService['results']>>;

describe('/api/campaigns/:id/shortlist', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  // Companies that both campaigns have found.
  let a: string;
  let b: string;
  let c: string;
  let campaign: string;
  let otherCampaign: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = configureApp(moduleRef.createNestApplication());
    // Listens itself, because supertest would stop the server after the first of
    // several simultaneous requests.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  const createCompany = async (name: string) => {
    const data = { name, sector: 'Yazılım' };
    return (await prisma.company.create({ data })).id;
  };

  const createCampaign = async (companyIds: string[]) => {
    const { id } = await prisma.campaign.create({
      data: {
        name: 'Staj',
        cities: ['Ankara'],
        sectors: ['Yazılım'],
        conditions: [],
        results: {
          create: companyIds.map((companyId) => ({
            companyId,
            matchReasons: [{ type: 'city', value: 'Ankara' }],
            unknownConditions: [],
            verificationRequired: true,
          })),
        },
      },
    });
    return id;
  };

  beforeEach(async () => {
    await resetDatabase(prisma);
    a = await createCompany('A');
    b = await createCompany('B');
    c = await createCompany('C');
    campaign = await createCampaign([a, b, c]);
    otherCampaign = await createCampaign([a, b, c]);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => app.close());

  const get = (campaignId: string, list = 'shortlist') =>
    request(app.getHttpServer()).get(`/api/campaigns/${campaignId}/${list}`);
  const put = (campaignId: string, body?: object) =>
    request(app.getHttpServer())
      .put(`/api/campaigns/${campaignId}/shortlist`)
      .send(body);

  const save = async (campaignId: string, companyIds: string[]) => {
    const { body } = await put(campaignId, { companyIds }).expect(200);
    return body;
  };
  // The names of the listed companies.
  const listed = async (campaignId: string) => {
    const { body } = await get(campaignId).expect(200);
    return (body as ResultsResponse).results.map(({ company }) => company.name);
  };

  it('is empty at first', async () => {
    const { body } = await get(campaign).expect(200);

    expect(body).toEqual({ total: 0, results: [] });
  });

  it('shows the saved companies as the results do', async () => {
    const saved = await save(campaign, [c, a]);

    const { body: shortlist } = await get(campaign).expect(200);
    const { body: all } = await get(campaign, 'results').expect(200);
    expect(shortlist).toMatchObject({
      total: 2,
      results: [
        { company: { id: a, name: 'A' }, shortlisted: true },
        { company: { id: c, name: 'C' }, shortlisted: true },
      ],
    });
    expect(shortlist.results).toEqual([all.results[0], all.results[2]]);
    expect(saved).toEqual(shortlist);
  });

  it('is replaced as a whole', async () => {
    await save(campaign, [a, b]);
    await save(campaign, [b, c]);

    expect(await listed(campaign)).toEqual(['B', 'C']);
  });

  it('stays the same when a request is repeated', async () => {
    const first = await save(campaign, [a, b]);

    expect(await save(campaign, [a, b])).toEqual(first);
    expect(await listed(campaign)).toEqual(['A', 'B']);
  });

  it('contains a company once, however often it is sent', async () => {
    await save(campaign, [b, a, b, b]);

    expect(await listed(campaign)).toEqual(['A', 'B']);
  });

  it('is cleared by an empty list', async () => {
    await save(campaign, [a, b]);
    await save(campaign, []);

    expect(await listed(campaign)).toEqual([]);
  });

  it('belongs to one campaign', async () => {
    await save(campaign, [a]);
    expect(await listed(otherCampaign)).toEqual([]);

    await save(otherCampaign, [b, c]);
    expect(await listed(campaign)).toEqual(['A']);

    await save(campaign, []);
    expect(await listed(otherCampaign)).toEqual(['B', 'C']);
  });

  it.each([
    ['is a result of another campaign only', true],
    ['does not exist', false],
  ])(
    'stays as it was when a company %s',
    async (_, isResultOfAnotherCampaign) => {
      let unknown: string = randomUUID();
      if (isResultOfAnotherCampaign) {
        unknown = await createCompany('D');
        await createCampaign([unknown]);
      }
      await save(campaign, [a, b]);

      const { body } = await put(campaign, {
        companyIds: [c, unknown],
      }).expect(400);

      expect(body.message).toBe(`Not a result of this campaign: ${unknown}`);
      expect(await listed(campaign)).toEqual(['A', 'B']);
    },
  );

  it.each([
    ['no body', undefined, /expected object/],
    ['no list', {}, /^companyIds: /],
    ['one id instead of a list', { companyIds: randomUUID() }, /^companyIds: /],
    ['a malformed id', { companyIds: ['1'] }, /^companyIds\.0: /],
    ['a misspelled field', { companyIds: [], companyId: '1' }, /companyId/],
  ])('stays as it was after a request with %s', async (_, input, message) => {
    await save(campaign, [a, b]);

    const { body } = await put(campaign, input).expect(400);

    expect(body.message).toEqual([expect.stringMatching(message)]);
    expect(await listed(campaign)).toEqual(['A', 'B']);
  });

  it('stays as it was when saving fails halfway', async () => {
    await save(campaign, [a, b]);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await prisma.$executeRaw`
      ALTER TABLE "ShortlistItem" ADD CONSTRAINT refuse CHECK (false) NOT VALID`;
    try {
      await put(campaign, { companyIds: [c] }).expect(500);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "ShortlistItem" DROP CONSTRAINT refuse`;
    }

    expect(await listed(campaign)).toEqual(['A', 'B']);
  });

  it('is never a mixture of lists that are saved at the same time', async () => {
    await save(campaign, [a, b, c]);

    await Promise.all(
      [[a], [b], [c], [a], [b], [c]].map((ids) => save(campaign, ids)),
    );

    expect(await listed(campaign)).toHaveLength(1);
  });

  it('answers 404 for an unknown campaign', async () => {
    const unknown = randomUUID();

    for (const answer of [get(unknown), put(unknown, { companyIds: [a] })]) {
      const { body } = await answer.expect(404);
      expect(body.message).toBe('Campaign not found');
    }
  });

  it('answers 400 for a malformed campaign id', async () => {
    await get('1').expect(400);
    await put('1', { companyIds: [] }).expect(400);
  });
});
