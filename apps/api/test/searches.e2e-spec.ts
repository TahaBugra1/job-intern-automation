import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { text } from 'node:stream/consumers';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma.service.js';
import {
  type CompanyRecord,
  SampleCompanySource,
} from '../src/sample-company-source.js';
import type { SearchService } from '../src/search.service.js';
import { resetDatabase } from './support/reset-database.js';

type SearchResponse = Awaited<ReturnType<SearchService['search']>>;
type ResultsResponse = Awaited<ReturnType<SearchService['results']>>;

const engineers = (value: number) => ({
  key: 'engineerCount',
  operator: 'gte',
  value,
  required: true,
});

// A company of its own that fits the campaigns below.
const record = (
  externalRecordId: string,
  change: Partial<CompanyRecord> = {},
): CompanyRecord => ({
  source: 'kaynak-a',
  externalRecordId,
  name: `Örnek ${externalRecordId}`,
  sector: 'Yazılım',
  identifier: { scheme: 'ornek-sicil', value: externalRecordId },
  offices: [{ city: 'İstanbul', address: null }],
  url: `https://kaynak-a.example/sirket/${externalRecordId}`,
  checkedAt: '2026-12-01T09:00:00.000Z',
  attributes: {},
  ...change,
});

describe('searches and results of a campaign', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let source: SampleCompanySource;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = configureApp(moduleRef.createNestApplication());
    // Listens itself, because supertest would stop the server after the first of
    // several simultaneous requests.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    source = app.get(SampleCompanySource);
  });

  beforeEach(() => resetDatabase(prisma));
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => app.close());

  const createCampaign = async (
    change: Partial<Prisma.CampaignCreateInput> = {},
  ) => {
    const { id } = await prisma.campaign.create({
      data: {
        name: 'Staj',
        cities: ['İstanbul', 'Ankara'],
        sectors: ['Yazılım'],
        conditions: [],
        ...change,
      },
    });
    return id;
  };

  // What a browser sends for fetch(url, { method: 'POST', headers }) without a body.
  const post = (campaignId: string) =>
    request(app.getHttpServer())
      .post(`/api/campaigns/${campaignId}/searches`)
      .set('Content-Type', 'application/json');

  // Searches the sample source, or the given records instead.
  const search = async (
    campaignId: string,
    records?: CompanyRecord[],
  ): Promise<SearchResponse> => {
    if (records) vi.spyOn(source, 'findAll').mockResolvedValue(records);
    return (await post(campaignId).expect(200)).body;
  };

  const getResults = async (campaignId: string): Promise<ResultsResponse> => {
    const { body } = await request(app.getHttpServer())
      .get(`/api/campaigns/${campaignId}/results`)
      .expect(200);
    return body;
  };

  // Everything a search can write.
  const stored = () =>
    prisma.company.findMany({
      orderBy: { id: 'asc' },
      include: {
        offices: { orderBy: { id: 'asc' } },
        sourceRecords: {
          orderBy: { id: 'asc' },
          include: { conflicts: { orderBy: { incomingValue: 'asc' } } },
        },
        campaignResults: { orderBy: { campaignId: 'asc' } },
      },
    });

  const counts = async () => ({
    companies: await prisma.company.count(),
    sourceRecords: await prisma.sourceRecord.count(),
    offices: await prisma.office.count(),
    results: await prisma.campaignResult.count(),
  });

  describe('search', () => {
    it('adds the sample companies that fit the campaign', async () => {
      const id = await createCampaign({ conditions: [engineers(15)] });

      expect(await search(id)).toEqual({
        matchedTotal: 4,
        alreadyPresent: 0,
        added: 4,
        limit: 25,
        limitReached: false,
        conflicts: [],
        source: 'sample',
      });
      // Not the namesake with 12 engineers, nor the ones in İzmir and in logistics.
      expect(await getResults(id)).toMatchObject({
        total: 4,
        results: [
          // No identity.
          {
            company: { name: 'Örnek Bulut' },
            identityKnown: false,
            verificationRequired: true,
          },
          // No job posting.
          { company: { name: 'Örnek Mobil' }, verificationRequired: false },
          {
            company: { name: 'Örnek Veri' },
            verificationRequired: true,
            unknownConditions: [{ condition: engineers(15), values: [] }],
          },
          {
            company: { name: 'Örnek Yazılım A.Ş.' },
            verificationRequired: false,
            unknownConditions: [],
          },
        ],
      });
    });

    it('merges sources by identity and never by name', async () => {
      const id = await createCampaign();

      expect(await search(id)).toMatchObject({ matchedTotal: 5, added: 5 });

      const { results } = await getResults(id);
      expect(results.slice(3)).toMatchObject([
        {
          company: { name: 'Örnek Yazılım A.Ş.' },
          offices: [{ city: 'Ankara' }, { city: 'İstanbul' }],
          sources: [{ source: 'kaynak-a' }, { source: 'kaynak-b' }],
        },
        {
          company: { name: 'Örnek Yazılım Ltd. Şti.' },
          offices: [{ city: 'İstanbul' }],
          sources: [{ source: 'kaynak-a' }],
        },
      ]);
    });

    it('changes nothing when it is repeated', async () => {
      const id = await createCampaign();
      const first = await search(id);
      const before = await stored();

      expect(await search(id)).toEqual({
        ...first,
        alreadyPresent: 5,
        added: 0,
      });
      expect(await stored()).toEqual(before);
    });

    it('stores a record once that the source repeats in one answer', async () => {
      const id = await createCampaign();

      expect(await search(id, [record('A'), record('A')])).toMatchObject({
        matchedTotal: 1,
        added: 1,
      });
      expect(await counts()).toEqual({
        companies: 1,
        sourceRecords: 1,
        offices: 1,
        results: 1,
      });
    });

    it('counts only new companies against the limit', async () => {
      const id = await createCampaign({ resultLimit: 2 });
      await search(id, [record('A')]);

      expect(
        await search(id, [record('A'), record('B'), record('C')]),
      ).toMatchObject({
        matchedTotal: 3,
        alreadyPresent: 1,
        added: 2,
        limit: 2,
        limitReached: false,
      });
      expect(await getResults(id)).toMatchObject({ total: 3 });
    });

    it('leaves companies above the limit to the next search', async () => {
      const id = await createCampaign({ resultLimit: 2 });
      const all = [record('A'), record('B'), record('C'), record('D')];
      await search(id, [record('A')]);

      expect(await search(id, all)).toMatchObject({
        matchedTotal: 4,
        alreadyPresent: 1,
        added: 2,
        limitReached: true,
      });
      expect(await getResults(id)).toMatchObject({
        total: 3,
        // In the order of the source.
        results: [
          { company: { name: 'Örnek A' } },
          { company: { name: 'Örnek B' } },
          { company: { name: 'Örnek C' } },
        ],
      });

      expect(await search(id, all)).toMatchObject({
        matchedTotal: 4,
        alreadyPresent: 3,
        added: 1,
        limitReached: false,
      });
      expect(await getResults(id)).toMatchObject({ total: 4 });
    });

    it('uses the stored companies for another campaign', async () => {
      const first = await createCampaign();
      const second = await createCampaign();
      await search(first);

      expect(await search(second)).toMatchObject({
        matchedTotal: 5,
        alreadyPresent: 0,
        added: 5,
      });
      expect(await counts()).toEqual({
        companies: 7,
        sourceRecords: 8,
        offices: 8,
        results: 10,
      });
    });

    it('updates a known record and adds only new offices', async () => {
      const id = await createCampaign({ conditions: [engineers(10)] });
      await search(id, [
        record('A', {
          offices: [{ city: 'İstanbul', address: 'Örnek Cad. 1' }],
          attributes: { engineerCount: 5 },
        }),
      ]);
      const [company] = await stored();

      const update = record('A', {
        offices: [
          { city: 'ISTANBUL ', address: 'örnek cad 1' },
          { city: 'Ankara', address: null },
        ],
        url: 'https://kaynak-a.example/yeni',
        checkedAt: '2026-12-05T09:00:00.000Z',
        attributes: { engineerCount: 10 },
      });

      expect(await search(id, [update])).toMatchObject({ added: 1 });
      expect(await stored()).toMatchObject([
        {
          id: company.id,
          sourceRecords: [
            {
              id: company.sourceRecords[0].id,
              url: update.url,
              checkedAt: new Date(update.checkedAt),
              raw: update,
            },
          ],
        },
      ]);
      expect((await getResults(id)).results[0].offices).toEqual([
        { city: 'Ankara', address: null },
        { city: 'İstanbul', address: 'Örnek Cad. 1' },
      ]);
    });

    it('gives each record without a usable identity its own company', async () => {
      const id = await createCampaign();
      const records = [
        record('A', { identifier: null }),
        record('B', { identifier: { scheme: 'ornek-sicil', value: ' ' } }),
        record('C', { identifier: { scheme: 'ornek-sicil', value: ' ' } }),
      ];
      const unknown = { identifierScheme: null, identifierValue: null };

      expect(await search(id, records)).toMatchObject({ matchedTotal: 3 });
      expect(await search(id, records)).toMatchObject({
        matchedTotal: 3,
        alreadyPresent: 3,
        conflicts: [],
      });
      expect(await stored()).toMatchObject(
        records.map(() => ({ ...unknown, sourceRecords: [unknown] })),
      );
    });

    it('asks for verification when sources disagree, and keeps both answers', async () => {
      const id = await createCampaign({ conditions: [engineers(10)] });
      const sources = [
        record('A', { source: 'kaynak-b', attributes: { engineerCount: 5 } }),
        record('A', { attributes: { engineerCount: 40 } }),
      ];

      expect(await search(id, sources)).toMatchObject({ matchedTotal: 1 });
      expect(await getResults(id)).toMatchObject({
        results: [
          {
            sources: [{ source: 'kaynak-a' }, { source: 'kaynak-b' }],
            unknownConditions: [{ condition: engineers(10), values: [5, 40] }],
            verificationRequired: true,
            identityConflict: false,
          },
        ],
      });
      expect(
        await prisma.sourceRecord.findMany({
          select: { raw: true },
          orderBy: { source: 'desc' },
        }),
      ).toEqual(sources.map((raw) => ({ raw })));
    });

    it('answers 404 to an unknown campaign without asking the source', async () => {
      const findAll = vi.spyOn(source, 'findAll');

      const { body } = await post(randomUUID()).expect(404);

      expect(body.message).toBe('Campaign not found');
      expect(findAll).not.toHaveBeenCalled();
    });

    it('answers 400 to a malformed campaign id', async () => {
      await post('1').expect(400);
    });
  });

  describe('simultaneous searches', () => {
    it('add each company to the campaign once', async () => {
      const id = await createCampaign();

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => search(id)),
      );

      const added = responses.map((response) => response.added);
      expect(added.sort((a, b) => a - b)).toEqual([0, 0, 0, 0, 5]);
      expect(await counts()).toEqual({
        companies: 7,
        sourceRecords: 8,
        offices: 8,
        results: 5,
      });
    });

    it('create a company once for two campaigns', async () => {
      const ids = [await createCampaign(), await createCampaign()];

      const responses = await Promise.all(ids.map((id) => search(id)));

      expect(responses).toMatchObject([{ added: 5 }, { added: 5 }]);
      expect(await counts()).toEqual({
        companies: 7,
        sourceRecords: 8,
        offices: 8,
        results: 10,
      });
    });
  });

  describe('failures', () => {
    const logged = () =>
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // Changes a stored company, adds one, and finds a conflict.
    const news = [
      record('A', { url: 'https://kaynak-a.example/yeni' }),
      record('B', { identifier: { scheme: 'ornek-sicil', value: '2' } }),
      record('C'),
    ];

    it('of the source are answered with 502 and store nothing', async () => {
      const id = await createCampaign();
      await search(id, [record('A')]);
      const before = await stored();
      const log = logged();
      const offline = new Error('offline');
      vi.spyOn(source, 'findAll').mockRejectedValue(offline);

      const { body } = await post(id).expect(502);

      expect(body.message).toBe('The company source failed');
      expect(log).toHaveBeenCalledWith(expect.any(String), offline.stack);
      expect(await stored()).toEqual(before);
    });

    it('cannot leave a transaction open, because the source is asked first', async () => {
      const id = await createCampaign();
      let open: unknown;
      vi.spyOn(source, 'findAll').mockImplementation(async () => {
        open = await prisma.$queryRaw`
          SELECT pid FROM pg_stat_activity
          WHERE datname = current_database() AND state LIKE 'idle in transaction%'`;
        return [record('A')];
      });

      await post(id).expect(200);

      expect(open).toEqual([]);
    });

    it('of the last write undo everything, and the next search works', async () => {
      const id = await createCampaign();
      await search(id, [record('A'), record('B')]);
      const before = await stored();
      const log = logged();
      vi.spyOn(source, 'findAll').mockResolvedValue(news);

      await prisma.$executeRaw`
        ALTER TABLE "CampaignResult" ADD CONSTRAINT refuse CHECK (false) NOT VALID`;
      try {
        await post(id).expect(500);
      } finally {
        await prisma.$executeRaw`
          ALTER TABLE "CampaignResult" DROP CONSTRAINT refuse`;
      }

      expect(log).toHaveBeenCalledOnce();
      expect(await stored()).toEqual(before);
      expect(await search(id, news)).toMatchObject({
        matchedTotal: 3,
        alreadyPresent: 2,
        added: 1,
        conflicts: [{ externalRecordId: 'B' }],
      });
    });

    it('caused by a writer that takes no turns are answered with 409', async () => {
      const id = await createCampaign();
      const log = logged();
      vi.spyOn(source, 'findAll').mockResolvedValue([record('A'), record('B')]);

      const response = await prisma.$transaction(async (other) => {
        await other.company.create({
          data: {
            name: 'Başka yazar',
            sector: 'Yazılım',
            identifierScheme: 'ornek-sicil',
            identifierValue: 'B',
          },
        });
        // The search cannot see that company, and waits when it creates the same one.
        const answer = post(id).then((response) => response);
        await vi.waitFor(async () => {
          const waiting = await prisma.$queryRaw`
            SELECT pid FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event = 'transactionid'`;
          expect(waiting).toHaveLength(1);
        });
        return { answer };
      });

      expect((await response.answer).status).toBe(409);
      expect(log).toHaveBeenCalledOnce();
      expect(await stored()).toMatchObject([{ name: 'Başka yazar' }]);
      expect(await search(id)).toMatchObject({ added: 2 });
    });
  });

  describe('the JSON rule', () => {
    it('accepts a request without a body, even without its length', async () => {
      const id = await createCampaign();
      const { hostname, port } = new URL(await app.getUrl());

      // As curl -X POST sends it. Browsers and Node add a Content-Length of 0.
      const socket = connect(Number(port), hostname);
      socket.write(
        [
          `POST /api/campaigns/${id}/searches HTTP/1.1`,
          'Host: 127.0.0.1',
          'Content-Type: application/json',
          'Connection: close',
          '\r\n',
        ].join('\r\n'),
      );

      expect(await text(socket)).toMatch(/^HTTP\/1\.1 200 /);
    });

    // Everything a page may send without the browser asking this API first.
    it.each([
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=x',
      'text/plain',
      'text/plain; application/json',
      undefined,
    ])('keeps other websites from searching with type %s', async (type) => {
      const id = await createCampaign();
      const findAll = vi.spyOn(source, 'findAll');

      await request(app.getHttpServer())
        .post(`/api/campaigns/${id}/searches`)
        .set({
          Origin: 'https://baska-site.example',
          ...(type && { 'Content-Type': type }),
        })
        .expect(415);

      expect(findAll).not.toHaveBeenCalled();
      expect(await stored()).toEqual([]);
    });
  });

  describe('identity conflicts', () => {
    const identity = (value: string) => ({ scheme: 'ornek-sicil', value });

    it('are reported once for each new identity', async () => {
      const id = await createCampaign();
      await search(id, [record('A', { identifier: identity('1') })]);
      const [before] = await stored();
      const searchWith = async (value: string) =>
        (await search(id, [record('A', { identifier: identity(value) })]))
          .conflicts;
      const conflictWith = (value: string) => ({
        source: 'kaynak-a',
        externalRecordId: 'A',
        companyId: before.id,
        currentIdentifier: identity('1'),
        incomingIdentifier: identity(value),
      });

      expect(await searchWith('2')).toEqual([conflictWith('2')]);
      expect(await searchWith('2')).toEqual([]);
      expect(await searchWith('3')).toEqual([conflictWith('3')]);

      // Nothing else has changed: no other company, link or identity.
      expect(await stored()).toEqual([
        {
          ...before,
          sourceRecords: [
            {
              ...before.sourceRecords[0],
              conflicts: [
                expect.objectContaining({
                  sourceRecordPk: before.sourceRecords[0].id,
                  incomingScheme: 'ornek-sicil',
                  incomingValue: '2',
                }),
                expect.objectContaining({ incomingValue: '3' }),
              ],
            },
          ],
        },
      ]);
    });

    it('do not bring in the data of what may be another company', async () => {
      const id = await createCampaign({ conditions: [engineers(10)] });
      await search(id, [record('A', { attributes: { engineerCount: 40 } })]);
      const [before] = await stored();

      const other = record('A', {
        identifier: identity('2'),
        offices: [{ city: 'Ankara', address: null }],
        url: 'https://kaynak-a.example/baska',
        checkedAt: '2026-12-05T09:00:00.000Z',
        attributes: { engineerCount: 5 },
      });

      // Still the company that fits, not the one that does not.
      expect(await search(id, [other])).toMatchObject({ matchedTotal: 1 });
      expect(await stored()).toEqual([
        {
          ...before,
          sourceRecords: [
            {
              ...before.sourceRecords[0],
              conflicts: [expect.objectContaining({ incomingValue: '2' })],
            },
          ],
        },
      ]);
    });

    it.each([
      ['another company has', [record('B', { identifier: identity('1') })]],
      ['no company has', []],
    ])(
      'arise when a record without identity gets one that %s',
      async (_, others) => {
        const id = await createCampaign();
        await search(id, [record('A', { identifier: null }), ...others]);
        const before = await stored();
        const { id: companyId } = before.find(
          ({ name }) => name === 'Örnek A',
        )!;

        expect(
          await search(id, [
            record('A', { identifier: identity('1') }),
            ...others,
          ]),
        ).toMatchObject({
          matchedTotal: before.length,
          added: 0,
          conflicts: [
            {
              companyId,
              currentIdentifier: null,
              incomingIdentifier: identity('1'),
            },
          ],
        });
        // No merge, and no identity for the company that had none.
        expect(await stored()).toMatchObject(
          before.map(({ id, identifierValue }) => ({ id, identifierValue })),
        );
        expect(await prisma.company.count()).toBe(before.length);
      },
    );

    it.each([
      ['no identity', null],
      ['a blank scheme', { scheme: ' ', value: '2' }],
      ['a blank value', { scheme: 'ornek-sicil', value: '' }],
    ])(
      'do not arise when a known record comes with %s',
      async (_, identifier) => {
        const id = await createCampaign();
        await search(id, [record('A')]);
        const [before] = await stored();
        const update = record('A', { identifier, url: 'https://yeni.example' });

        expect(await search(id, [update])).toMatchObject({ conflicts: [] });
        expect(await stored()).toEqual([
          {
            ...before,
            sourceRecords: [
              { ...before.sourceRecords[0], url: update.url, raw: update },
            ],
          },
        ]);
      },
    );

    it('show in every campaign, also in results from before', async () => {
      const [first, second] = [await createCampaign(), await createCampaign()];
      await search(first, [record('A')]);
      expect(await getResults(first)).toMatchObject({
        results: [{ identityConflict: false, verificationRequired: false }],
      });

      await search(second, [record('A', { identifier: identity('2') })]);

      for (const id of [first, second]) {
        expect(await getResults(id)).toMatchObject({
          results: [{ identityConflict: true, verificationRequired: true }],
        });
      }
      expect(
        await prisma.campaignResult.findMany({ where: { campaignId: second } }),
      ).toMatchObject([{ verificationRequired: true }]);
    });
  });

  describe('results', () => {
    it('describe the company, where it was found and why it fits', async () => {
      const jobPosting = {
        key: 'hasJobPosting',
        operator: 'eq',
        value: true,
        required: false,
      };
      const id = await createCampaign({
        conditions: [engineers(10), jobPosting],
      });
      await search(id, [
        record('A', {
          offices: [{ city: 'Ankara', address: 'Örnek Sok. 2' }],
          attributes: { engineerCount: 40 },
        }),
      ]);

      expect(await getResults(id)).toEqual({
        total: 1,
        results: [
          {
            company: {
              id: expect.any(String),
              name: 'Örnek A',
              sector: 'Yazılım',
            },
            offices: [{ city: 'Ankara', address: 'Örnek Sok. 2' }],
            sources: [
              {
                source: 'kaynak-a',
                url: 'https://kaynak-a.example/sirket/A',
                checkedAt: '2026-12-01T09:00:00.000Z',
              },
            ],
            matchReasons: [
              { type: 'city', value: 'Ankara' },
              { type: 'sector', value: 'Yazılım' },
              { type: 'condition', condition: engineers(10), value: 40 },
            ],
            unknownConditions: [{ condition: jobPosting, values: [] }],
            verificationRequired: false,
            identityKnown: true,
            identityConflict: false,
            possibleDuplicates: [],
            shortlisted: false,
          },
        ],
      });
    });

    it('are empty before the first search', async () => {
      const id = await createCampaign();
      await search(await createCampaign());

      expect(await getResults(id)).toEqual({ total: 0, results: [] });
    });

    it('show which companies are on the shortlist of that campaign', async () => {
      const [first, second] = [await createCampaign(), await createCampaign()];
      await search(first, [record('A'), record('B')]);
      await search(second);
      const { results } = await getResults(first);
      await prisma.shortlistItem.create({
        data: { campaignId: first, companyId: results[1].company.id },
      });

      expect(await getResults(first)).toMatchObject({
        results: [{ shortlisted: false }, { shortlisted: true }],
      });
      expect(await getResults(second)).toMatchObject({
        results: [{ shortlisted: false }, { shortlisted: false }],
      });
    });

    it('are sorted by name, and namesakes keep a fixed order', async () => {
      const id = await createCampaign();
      const namesakes = Array.from({ length: 8 }, () => 'Çınar');
      await search(
        id,
        ['Zeytin', ...namesakes, 'Ahlat'].map((name, i) =>
          record(`${i}`, { name }),
        ),
      );

      const { results } = await getResults(id);
      expect(results.map(({ company }) => company.name)).toEqual([
        'Ahlat',
        ...namesakes,
        'Zeytin',
      ]);
      const ids = results.slice(1, -1).map(({ company }) => company.id);
      expect(ids).toEqual([...ids].sort());
    });

    it('answer 404 for an unknown campaign and 400 for a malformed id', async () => {
      const server = app.getHttpServer();

      const { body } = await request(server)
        .get(`/api/campaigns/${randomUUID()}/results`)
        .expect(404);
      expect(body.message).toBe('Campaign not found');
      await request(server).get('/api/campaigns/1/results').expect(400);
    });
  });
});
