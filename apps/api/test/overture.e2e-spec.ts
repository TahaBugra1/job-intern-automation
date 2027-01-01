import { randomBytes, randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { LimitedDownload } from '../src/limited-download.js';
import { importOverture } from '../src/overture-places.js';
import { PrismaService } from '../src/prisma.service.js';
import type { SearchService } from '../src/search.service.js';
import { resetDatabase } from './support/reset-database.js';
import {
  elsewhere,
  type Place,
  place,
  RELEASE,
  syntheticOverture,
} from './support/synthetic-overture.js';

type SearchResponse = Awaited<ReturnType<SearchService['search']>>;
type ResultsResponse = Awaited<ReturnType<SearchService['results']>>;

const MIB = 1024 * 1024;
const tenEngineers = {
  key: 'engineerCount',
  operator: 'gte',
  value: 10,
  required: true,
};
const named = (primary: string, change: Partial<Place> = {}) =>
  place({ names: { primary }, ...change });

describe('companies from Overture', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const start = async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const started = configureApp(
      moduleRef.createNestApplication<INestApplication<App>>(),
    );
    // Listens itself, because supertest would stop the server after the first of
    // several simultaneous requests.
    await started.listen(0, '127.0.0.1');
    return started;
  };

  beforeAll(async () => {
    app = await start();
    prisma = app.get(PrismaService);
  });

  beforeEach(() => resetDatabase(prisma));
  afterAll(() => app.close());

  const importPlaces = (...places: Place[]) => {
    const { send } = syntheticOverture([...places, elsewhere()]);
    return importOverture(prisma, new LimitedDownload(send));
  };

  const createCampaign = async (change: object = {}): Promise<string> => {
    const { body } = await request(app.getHttpServer())
      .post('/api/campaigns')
      .send({
        name: 'Staj',
        cities: ['Ankara'],
        sectors: ['Yazılım'],
        source: 'overture',
        ...change,
      })
      .expect(201);
    return body.id;
  };

  const post = (campaignId: string) =>
    request(app.getHttpServer())
      .post(`/api/campaigns/${campaignId}/searches`)
      .set('Content-Type', 'application/json');
  const search = async (campaignId: string): Promise<SearchResponse> =>
    (await post(campaignId).expect(200)).body;

  const getResults = async (campaignId: string): Promise<ResultsResponse> => {
    const { body } = await request(app.getHttpServer())
      .get(`/api/campaigns/${campaignId}/results`)
      .expect(200);
    return body;
  };
  const namesIn = async (campaignId: string) =>
    (await getResults(campaignId)).results.map(({ company }) => company.name);

  // Everything that an import or a search can write.
  const stored = async () => ({
    imports: await prisma.sourceImport.findMany(),
    results: await prisma.campaignResult.findMany(),
    companies: await prisma.company.findMany({
      orderBy: { id: 'asc' },
      include: { offices: true, sourceRecords: true },
    }),
  });

  it('are found with what the source says, and nothing is taken for certain', async () => {
    const id = '11111111-2222-4333-8444-555555555555';
    await importPlaces(place({ id }));
    const campaign = await createCampaign({ conditions: [tenEngineers] });

    expect(await search(campaign)).toEqual({
      matchedTotal: 1,
      alreadyPresent: 0,
      added: 1,
      limit: 25,
      limitReached: false,
      conflicts: [],
      source: 'overture',
    });
    expect(await getResults(campaign)).toEqual({
      total: 1,
      results: [
        {
          company: {
            id: expect.any(String),
            name: 'Örnek Yazılım',
            sector: 'Yazılım',
          },
          offices: [{ city: 'Ankara', address: 'Örnek Cad. 1, Çankaya' }],
          sources: [
            {
              source: 'overture',
              url: expect.stringContaining(id),
              checkedAt: expect.any(String),
              listing: {
                recordId: id,
                release: RELEASE,
                category: 'software_development',
                website: 'https://www.ornek.example/',
                provider: 'meta',
                license: 'CDLA-Permissive-2.0',
                updatedOn: '2026-01-12',
              },
            },
          ],
          matchReasons: [
            { type: 'city', value: 'Ankara' },
            {
              type: 'sector',
              value: 'Yazılım',
              category: 'software_development',
            },
          ],
          unknownConditions: [{ condition: tenEngineers, values: [] }],
          verificationRequired: true,
          identityKnown: false,
          identityConflict: false,
          possibleDuplicates: [],
          shortlisted: false,
        },
      ],
    });
    // The id belongs to the record. It says nothing about who the company is.
    expect(await prisma.sourceRecord.findMany()).toMatchObject([
      { externalRecordId: id, identifierScheme: null, identifierValue: null },
    ]);
  });

  it('join a campaign step by step, the most promising ones first', async () => {
    await importPlaces(
      named('Bilişim', {
        taxonomy: { primary: 'information_technology_company' },
        confidence: 0.99,
      }),
      named('Sitesiz', { websites: null }),
      named('İkinci', { confidence: 0.6 }),
      named('Birinci', { confidence: 0.9 }),
    );
    const id = await createCampaign({ resultLimit: 2 });

    expect(await search(id)).toMatchObject({
      matchedTotal: 4,
      alreadyPresent: 0,
      added: 2,
      limitReached: true,
    });
    expect(await namesIn(id)).toEqual(['Birinci', 'İkinci']);
    // The rest stays in the import, so a search takes no longer when that is large.
    expect(await prisma.company.count()).toBe(2);

    expect(await search(id)).toMatchObject({
      matchedTotal: 4,
      alreadyPresent: 2,
      added: 2,
      limitReached: false,
    });
    // By name, but the wider category last.
    expect(await namesIn(id)).toEqual([
      'Birinci',
      'İkinci',
      'Sitesiz',
      'Bilişim',
    ]);

    expect(await search(id)).toMatchObject({ alreadyPresent: 4, added: 0 });
  });

  it('are of both categories after the first search, software_development first', async () => {
    const wider = { taxonomy: { primary: 'information_technology_company' } };
    const many = (count: number, name: string, change?: Partial<Place>) =>
      Array.from({ length: count }, () => named(name, change));
    await importPlaces(...many(30, 'Yazılım'), ...many(10, 'Bilişim', wider));
    const id = await createCampaign();

    expect(await search(id)).toMatchObject({ matchedTotal: 40, added: 25 });
    expect(await namesIn(id)).toEqual([
      ...Array(20).fill('Yazılım'),
      ...Array(5).fill('Bilişim'),
    ]);
  });

  it('stay separate when they name the same website, and refer to each other', async () => {
    await importPlaces(
      named('Örnek', { websites: ['https://www.ornek.example/'] }),
      named('Örnek Yazılım', { websites: ['http://ORNEK.example/iletisim'] }),
      named('Başka', { websites: ['https://baska.example/'] }),
    );
    const id = await createCampaign();
    await search(id);

    const { results } = await getResults(id);
    expect(results).toMatchObject([
      { company: { name: 'Başka' }, possibleDuplicates: [] },
      { company: { name: 'Örnek' }, possibleDuplicates: ['Örnek Yazılım'] },
      { company: { name: 'Örnek Yazılım' }, possibleDuplicates: ['Örnek'] },
    ]);

    // Also when only one of them is on the shortlist.
    const { body } = await request(app.getHttpServer())
      .put(`/api/campaigns/${id}/shortlist`)
      .send({ companyIds: [results[1].company.id] })
      .expect(200);
    expect(body).toMatchObject({
      total: 1,
      results: [{ possibleDuplicates: ['Örnek Yazılım'] }],
    });
  });

  it('never mix with the sample companies', async () => {
    await importPlaces(named('Gerçek'));
    const real = await createCampaign();
    const sample = await createCampaign({ source: 'sample' });

    await search(real);
    await search(sample);

    expect(await namesIn(real)).toEqual(['Gerçek']);
    expect(await namesIn(sample)).toEqual([
      'Örnek Bulut',
      'Örnek Veri',
      'Örnek Yazılım A.Ş.',
    ]);
  });

  it('cannot be searched before the first import', async () => {
    const { body } = await post(await createCampaign()).expect(409);

    expect(body.message).toMatch(/import/);
    expect(await prisma.company.count()).toBe(0);
  });

  it('are replaced by the next import, except in the campaigns that have them', async () => {
    await importPlaces(named('Eski'));
    const first = await createCampaign();
    await search(first);

    await importPlaces(named('Yeni'));

    expect(await search(first)).toMatchObject({ matchedTotal: 1, added: 1 });
    expect(await namesIn(first)).toEqual(['Eski', 'Yeni']);
    const second = await createCampaign();
    await search(second);
    expect(await namesIn(second)).toEqual(['Yeni']);
  });

  it('may be up to a fifth fewer than at the last import', async () => {
    const importSome = (count: number) =>
      importPlaces(...Array.from({ length: count }, () => place()));

    // There is no list yet that a small one could replace.
    await importSome(10);
    await importSome(8);
    await expect(importSome(6)).rejects.toThrow(/only 6 .* had 8/i);
    await importSome(7);

    expect(await stored()).toMatchObject({
      imports: [{ records: Array.from({ length: 7 }, () => ({})) }],
    });
  });

  describe('that the user assesses', () => {
    const suitable = {
      decision: 'suitable',
      evidenceUrl: 'https://www.ornek.example/hakkimizda',
      note: 'Sitede yazılım geliştirdiği yazıyor.',
    };
    const unsuitable = {
      decision: 'unsuitable',
      evidenceUrl: 'https://www.ornek.example/urunler',
      note: 'Yalnız donanım satıyor.',
    };
    let campaign: string;
    // Only the first one is on the shortlist.
    let a: string;
    let b: string;

    const put = (path: string, body?: object) =>
      request(app.getHttpServer()).put(`/api/campaigns/${path}`).send(body);
    const saveShortlist = (campaignId: string, ...companyIds: string[]) =>
      put(`${campaignId}/shortlist`, { companyIds }).expect(200);
    const assess = (campaignId: string, companyId: string, input?: object) =>
      put(`${campaignId}/shortlist/${companyId}/assessment`, input);
    // Of A, then of B.
    const assessmentsIn = async (campaignId: string) =>
      (await getResults(campaignId)).results.map(
        ({ assessment }) => assessment,
      );

    beforeEach(async () => {
      await importPlaces(named('A'), named('B'));
      campaign = await createCampaign();
      await search(campaign);
      const { results } = await getResults(campaign);
      [a, b] = results.map(({ company }) => company.id);
      await saveShortlist(campaign, a);
    });

    it('show the decision, what it is based on and when it was made', async () => {
      expect(await assessmentsIn(campaign)).toEqual([undefined, undefined]);

      const before = Date.now();
      await assess(campaign, a, suitable).expect(200);
      const after = Date.now();

      const { results } = await getResults(campaign);
      expect(results.map(({ assessment }) => assessment)).toEqual([
        { ...suitable, reviewedAt: expect.any(String) },
        undefined,
      ]);
      const time = new Date(results[0].assessment!.reviewedAt).getTime();
      expect(time).toBeGreaterThanOrEqual(before);
      expect(time).toBeLessThanOrEqual(after);
      const { body: shortlist } = await request(app.getHttpServer())
        .get(`/api/campaigns/${campaign}/shortlist`)
        .expect(200);
      expect(shortlist.results).toEqual([results[0]]);
    });

    it('are not verified by it', async () => {
      const [before] = (await getResults(campaign)).results;
      const rows = await stored();

      await assess(campaign, a, suitable).expect(200);

      const [{ assessment, ...after }] = (await getResults(campaign)).results;
      expect(assessment).toMatchObject(suitable);
      expect(after).toEqual(before);
      expect(after.verificationRequired).toBe(true);
      expect(await stored()).toEqual(rows);
    });

    it('can be assessed again, which replaces the earlier decision', async () => {
      await assess(campaign, a, suitable).expect(200);
      const [first] = await assessmentsIn(campaign);

      await assess(campaign, a, unsuitable).expect(200);

      const [second] = await assessmentsIn(campaign);
      expect(second).toMatchObject(unsuitable);
      expect(new Date(second!.reviewedAt).getTime()).toBeGreaterThan(
        new Date(first!.reviewedAt).getTime(),
      );
    });

    it('can stay undecided without a page or a note', async () => {
      const undecided = { decision: 'undecided' };
      const shown = {
        ...undecided,
        evidenceUrl: null,
        note: null,
        reviewedAt: expect.any(String),
      };

      await assess(campaign, a, undecided).expect(200);
      expect(await assessmentsIn(campaign)).toEqual([shown, undefined]);

      // Nothing of an earlier assessment is left either.
      await assess(campaign, a, suitable).expect(200);
      await assess(campaign, a, undecided).expect(200);
      expect(await assessmentsIn(campaign)).toEqual([shown, undefined]);
    });

    it('need no note', async () => {
      await assess(campaign, a, suitable).expect(200);

      await assess(campaign, a, { ...unsuitable, note: undefined }).expect(200);

      expect((await assessmentsIn(campaign))[0]).toMatchObject({
        ...unsuitable,
        note: null,
      });
    });

    it('are assessed without a visit to the page', async () => {
      // Whatever opens a page looks up its host first.
      const lookup = vi.spyOn(dns, 'lookup');
      try {
        await assess(campaign, a, suitable).expect(200);
        await getResults(campaign);

        expect(lookup.mock.calls.flat()).not.toContain('www.ornek.example');
      } finally {
        lookup.mockRestore();
      }
    });

    it('are assessed for one campaign only', async () => {
      const other = await createCampaign();
      await search(other);
      await saveShortlist(other, a);

      await assess(campaign, a, suitable).expect(200);
      expect(await assessmentsIn(other)).toEqual([undefined, undefined]);

      await assess(other, a, unsuitable).expect(200);
      expect((await assessmentsIn(campaign))[0]).toMatchObject(suitable);
      expect((await assessmentsIn(other))[0]).toMatchObject(unsuitable);
    });

    it('keep the assessment when the shortlist is saved again, even without them', async () => {
      await assess(campaign, a, suitable).expect(200);
      const assessed = await assessmentsIn(campaign);

      await saveShortlist(campaign, a, b);
      expect(await assessmentsIn(campaign)).toEqual(assessed);

      await saveShortlist(campaign, b);
      expect(await assessmentsIn(campaign)).toEqual(assessed);
    });

    it('keep the assessment when the application starts again', async () => {
      await assess(campaign, a, suitable).expect(200);
      const before = await getResults(campaign);

      const restarted = await start();
      try {
        const { body } = await request(restarted.getHttpServer())
          .get(`/api/campaigns/${campaign}/results`)
          .expect(200);
        expect(body).toEqual(before);
      } finally {
        await restarted.close();
      }
    });

    it.each<[string, () => Promise<[string, string]>]>([
      ['one that is not on the shortlist', async () => [campaign, b]],
      [
        'one that is only on the shortlist of another campaign',
        async () => {
          const other = await createCampaign();
          await search(other);
          return [other, a];
        },
      ],
      ['one that does not exist', async () => [campaign, randomUUID()]],
      ['one in an unknown campaign', async () => [randomUUID(), a]],
      [
        'a company of the sample',
        async () => {
          const sample = await createCampaign({ source: 'sample' });
          await search(sample);
          const [{ company }] = (await getResults(sample)).results;
          await saveShortlist(sample, company.id);
          return [sample, company.id];
        },
      ],
    ])('do not include %s', async (_, choose) => {
      const [campaignId, companyId] = await choose();

      const { body } = await assess(campaignId, companyId, suitable).expect(
        404,
      );

      expect(body.message).toMatch(/on the shortlist of this campaign/);
      expect(await prisma.assessment.count()).toBe(0);
    });

    it('need well-formed ids', async () => {
      await assess('1', a, suitable).expect(400);
      await assess(campaign, '1', suitable).expect(400);
    });

    it.each([
      ['no body', undefined, /expected object/],
      ['no decision', { ...suitable, decision: undefined }, /^decision: /],
      ['no basis', { ...suitable, evidenceUrl: undefined }, /^evidenceUrl: /],
      [
        'a basis that is not a web page',
        { ...suitable, evidenceUrl: 'javascript:alert(1)' },
        /^evidenceUrl: /,
      ],
      [
        'a time of its own',
        { ...suitable, reviewedAt: '2020-01-01T00:00:00.000Z' },
        /reviewedAt/,
      ],
    ])(
      'keep the last assessment after one with %s',
      async (_, input, message) => {
        await assess(campaign, a, unsuitable).expect(200);
        const assessed = await assessmentsIn(campaign);

        const { body } = await assess(campaign, a, input).expect(400);

        expect(body.message).toEqual([expect.stringMatching(message)]);
        expect(await assessmentsIn(campaign)).toEqual(assessed);
      },
    );

    it('never show a mixture of assessments that are saved at the same time', async () => {
      const inputs = [suitable, unsuitable].flatMap((input) =>
        ['1', '2', '3'].map((note) => ({ ...input, note })),
      );

      await Promise.all(
        inputs.map((input) => assess(campaign, a, input).expect(200)),
      );

      const [saved] = await assessmentsIn(campaign);
      expect(
        inputs.map((input) => ({ ...input, reviewedAt: expect.any(String) })),
      ).toContainEqual(saved);
    });
  });

  describe('an import that fails', () => {
    it.each<[string, () => Promise<unknown>, RegExp]>([
      [
        'would pass the download limit',
        () => {
          // About 6 MiB, because random letters can hardly be compressed.
          const places = Array.from({ length: 6000 }, () =>
            named(randomBytes(1000).toString('hex')),
          );
          const { send } = syntheticOverture(places);
          return importOverture(prisma, new LimitedDownload(send, 4 * MIB));
        },
        /limit of 4 MiB/,
      ],
      [
        'loses its connection halfway',
        () => {
          const places = Array.from({ length: 20 }, () => place());
          const { send, ranges } = syntheticOverture(places, 1);
          const broken: typeof fetch = async (...request) => {
            if (ranges.length > 10) throw new TypeError('terminated');
            return send(...request);
          };
          return importOverture(prisma, new LimitedDownload(broken));
        },
        /terminated/,
      ],
      [
        'finds hardly any company in Ankara',
        () => importPlaces(elsewhere({ taxonomy: place().taxonomy })),
        /only 0 of 2 records .* in Ankara/i,
      ],
      [
        'can read only a part of the records',
        () => importPlaces(named('Yeni'), named('')),
        /1 of 3 records/,
      ],
      [
        'finds far fewer companies than the last one',
        () => importPlaces(named('Yeni')),
        /only 1 .* had 2/i,
      ],
      [
        'finds only one of the categories',
        () => {
          const { send } = syntheticOverture([named('Yeni')]);
          return importOverture(prisma, new LimitedDownload(send));
        },
        /information_technology_company/,
      ],
    ])('changes nothing when it %s', async (_, fail, reason) => {
      await importPlaces(named('A'), named('B', { confidence: 0.1 }));
      const id = await createCampaign({ resultLimit: 1 });
      await search(id);
      const before = await stored();

      await expect(fail()).rejects.toThrow(reason);

      expect(await stored()).toEqual(before);
      expect(await search(id)).toMatchObject({ alreadyPresent: 1, added: 1 });
      expect(await namesIn(id)).toEqual(['A', 'B']);
    });

    it('downloads nothing when it could not be stored', async () => {
      const send = vi.fn<typeof fetch>();

      await prisma.$executeRaw`ALTER TABLE "SourceImport" RENAME TO "Hidden"`;
      try {
        await expect(
          importOverture(prisma, new LimitedDownload(send)),
        ).rejects.toThrow(/SourceImport/);
      } finally {
        await prisma.$executeRaw`ALTER TABLE "Hidden" RENAME TO "SourceImport"`;
      }

      expect(send).not.toHaveBeenCalled();
    });
  });
});
