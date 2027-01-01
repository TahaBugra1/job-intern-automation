import { randomBytes } from 'node:crypto';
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

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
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
