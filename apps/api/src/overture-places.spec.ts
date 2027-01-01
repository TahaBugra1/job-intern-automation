import { randomBytes } from 'node:crypto';
import {
  at,
  elsewhere,
  type Place,
  place,
  RELEASE,
  syntheticOverture,
} from '../test/support/synthetic-overture.js';
import { LimitedDownload } from './limited-download.js';
import { readOverture } from './overture-places.js';

const NOW = new Date('2026-01-31T10:00:00.000Z');

const read = (places: Place[], newNames = {}) => {
  const { send } = syntheticOverture([...places, elsewhere()], 100, newNames);
  return readOverture(new LimitedDownload(send), NOW);
};
const readOne = async (change: Partial<Place>) =>
  (await read([place(change)])).records[0];

describe('readOverture', () => {
  it('describes a company by what the source says, without a legal identity', async () => {
    const id = '11111111-2222-4333-8444-555555555555';

    expect(await read([place({ id })])).toEqual({
      release: RELEASE,
      records: [
        {
          source: 'overture',
          externalRecordId: id,
          name: 'Örnek Yazılım',
          sector: 'Yazılım',
          identifier: null,
          offices: [{ city: 'Ankara', address: 'Örnek Cad. 1, Çankaya' }],
          url: `https://explore.overturemaps.org/?mode=inspect&feature=places.place.${id}#18/39.92/32.85`,
          checkedAt: '2026-01-31T10:00:00.000Z',
          attributes: {},
          listing: {
            release: RELEASE,
            category: 'software_development',
            website: 'https://www.ornek.example/',
            provider: 'meta',
            license: 'CDLA-Permissive-2.0',
            updatedOn: '2026-01-12',
          },
        },
      ],
      unusable: 0,
    });
  });

  it('takes no contact details', async () => {
    const text = JSON.stringify(await read([place()]));

    expect(text).not.toMatch(/kisi@|\+90/);
  });

  it('takes only software and IT companies in Ankara', async () => {
    const { records } = await read([
      place({ names: { primary: 'Yazılım' } }),
      place({
        names: { primary: 'Bilişim' },
        taxonomy: { primary: 'information_technology_company' },
      }),
      place({ taxonomy: { primary: 'restaurant' } }),
      place(at(28.97, 41.01)),
      // Inside the rectangle around Ankara, but in the neighbouring province.
      elsewhere(),
    ]);

    expect(records.map(({ name }) => name).sort()).toEqual([
      'Bilişim',
      'Yazılım',
    ]);
  });

  it.each(['ANKARA', 'altindaĞ', 'Yenimahalle, Ankara', 'ANKARA/POLATLI'])(
    'recognizes Ankara in the address part %s',
    async (locality) => {
      const record = await readOne({
        addresses: [{ freeform: null, locality, region: null }],
      });

      expect(record.offices).toMatchObject([{ city: 'Ankara' }]);
    },
  );

  it.each([
    ['Örnek Cad. 1', 'Ankara', 'Örnek Cad. 1'],
    ['Örnek Cad. 1 Çankaya/Ankara', 'ÇANKAYA', 'Örnek Cad. 1 Çankaya/Ankara'],
    [null, 'Çankaya', 'Çankaya'],
    [' ', 'Ankara', null],
  ])(
    'writes the street %j in %s as the address %j',
    async (freeform, locality, address) => {
      const record = await readOne({
        addresses: [{ freeform, locality, region: null }],
      });

      expect(record.offices).toEqual([{ city: 'Ankara', address }]);
    },
  );

  // Pages on other people's websites are no website of the company, and nothing from
  // LinkedIn may be used.
  it.each([
    [null],
    [['']],
    [['javascript:alert(1)']],
    [['https://tr.linkedin.com/company/ornek']],
    [['https://x.com/ornek']],
    [['https://wa.me/900000000000']],
  ])('leaves the website open when the source has %j', async (websites) => {
    expect((await readOne({ websites })).listing?.website).toBeNull();
  });

  it('keeps an unknown date and licence open', async () => {
    const [source] = place().sources;

    const { listing } = await readOne({
      sources: [{ ...source, license: null, update_time: null }],
    });

    expect(listing).toMatchObject({ license: null, updatedOn: null });
  });

  it('puts one record of the wider category after every four of software_development', async () => {
    const wider = { primary: 'information_technology_company' };
    const { records } = await read([
      // That they certainly exist says nothing about what they do.
      ...[1, 2, 3].map(() => place({ taxonomy: wider, confidence: 1 })),
      ...[1, 2, 3, 4, 5, 6].map(() => place({ confidence: 0.1 })),
    ]);

    expect(records.map(({ listing }) => listing!.category)).toEqual([
      ...[1, 2, 3, 4].map(() => 'software_development'),
      wider.primary,
      ...[5, 6].map(() => 'software_development'),
      // No place stays empty when one category has no more records.
      wider.primary,
      wider.primary,
    ]);
  });

  it('puts records with a website first, then those that most likely exist', async () => {
    const ids = [1, 2, 3, 4, 5, 6].map(
      (n) => `00000000-0000-4000-8000-00000000000${n}`,
    );
    const { records } = await read([
      place({ id: ids[5], confidence: 0.99, websites: null }),
      // Overture's documentation: no confidence information is available.
      place({ id: ids[4], confidence: null }),
      place({ id: ids[2], confidence: 0.5 }),
      place({ id: ids[1], confidence: 0.5 }),
      place({ id: ids[3], confidence: 0.2 }),
      place({ id: ids[0], confidence: 0.8 }),
    ]);

    expect(records.map(({ externalRecordId }) => externalRecordId)).toEqual(
      ids,
    );
  });

  describe('records that cannot be used', () => {
    const usable = Array.from({ length: 56 }, () => place());
    const three = [
      place({ names: { primary: ' ' } }),
      // PostgreSQL cannot store it.
      place({ names: { primary: 'Örnek\0' } }),
      // It may be in Ankara or in a province next to it.
      place({ addresses: null }),
    ];

    it('are left out and counted while they are few', async () => {
      const { records, unusable } = await read([...usable, ...three]);

      expect(records).toHaveLength(56);
      expect(unusable).toBe(3);
    });

    it('make it fail when they are more than one in twenty', async () => {
      await expect(
        read([...usable, ...three, place({ names: { primary: '' } })]),
      ).rejects.toMatchObject({
        message: expect.stringContaining('4 of 61 records'),
        // Where to look first.
        cause: { issues: [{ path: ['names', 'primary'] }] },
      });
    });
  });

  it.each([
    'websites',
    'locality',
    'freeform',
    'dataset',
    'license',
    'update_time',
  ])('fails when the source has another name for %s', async (field) => {
    await expect(read([place()], { [field]: 'renamed' })).rejects.toThrow(
      /not found|2 of 2 records/,
    );
  });

  it('fails when the source has another name for a category', async () => {
    const { send } = syntheticOverture([place(), place()]);

    await expect(readOverture(new LimitedDownload(send), NOW)).rejects.toThrow(
      /information_technology_company/,
    );
  });

  it('fails when the source names most places in another way', async () => {
    const [address] = place().addresses!;
    const coded = () =>
      place({ addresses: [{ ...address, locality: 'TR-06' }] });

    await expect(read([place(), coded(), coded()])).rejects.toThrow(
      /only 1 of 4 records .* in Ankara/i,
    );
  });

  describe('downloads', () => {
    it('only groups of rows that can contain Ankara, and no contact details', async () => {
      // Long, as in the real files. The reader does not skip less than 8 KiB.
      const long = () => [randomBytes(400).toString('hex')];
      const places = [at(28.97, 39.92), at(32.85, 39.92), at(32.85, 36.9)]
        .concat(at(32.85, 39.92))
        .flatMap((area) =>
          [place(), elsewhere({ addresses: place().addresses })].flatMap(
            (one) =>
              Array.from({ length: 25 }, () => ({
                ...one,
                ...area,
                emails: long(),
                phones: long(),
              })),
          ),
        );
      const { send, ranges, chunks } = syntheticOverture(places, 50);

      const { records } = await readOverture(new LimitedDownload(send), NOW);

      expect(records).toHaveLength(100);
      // The first range is the end of the file, which says where everything is.
      const read = ranges
        .slice(1)
        .flatMap(([start, end]) =>
          chunks.filter((chunk) => chunk.start < end && chunk.end > start),
        );
      expect(new Set(read.map(({ rowGroup }) => rowGroup))).toEqual(
        new Set([1, 3]),
      );
      const columns = read.map(({ column }) => column);
      expect(columns).toContain('websites');
      expect(columns).not.toContain('emails');
      expect(columns).not.toContain('phones');
    });

    it('nothing beyond the limit, even if everything fits the query', async () => {
      // About 6 MiB, because random letters can hardly be compressed.
      const { send, size } = syntheticOverture(
        Array.from({ length: 6000 }, () =>
          place({ names: { primary: randomBytes(1000).toString('hex') } }),
        ),
        100,
      );
      const limit = 4 * 1024 * 1024;
      expect(size).toBeGreaterThan(limit);
      const download = new LimitedDownload(send, limit);

      await expect(readOverture(download, NOW)).rejects.toThrow(/limit/);

      expect(download.received).toBeLessThan(limit);
      // It was already reading the data by then.
      expect(download.received).toBeGreaterThan(limit / 2);
    });

    it.each<
      [string, (documents: Record<string, any>, foreign: string) => void]
    >([
      [
        'a page of the catalogue',
        (documents, foreign) =>
          documents[`/${RELEASE}/places/place/collection.json`].links.push({
            rel: 'item',
            href: foreign,
          }),
      ],
      [
        'a file',
        (documents, foreign) =>
          (documents[
            `/${RELEASE}/places/place/00002/00002.json`
          ].assets.aws.href = foreign),
      ],
    ])('not %s that is at a foreign address', async (_, change) => {
      const { send, documents, urls } = syntheticOverture([place()]);
      change(documents, 'https://baska-site.example/00003');

      await expect(
        readOverture(new LimitedDownload(send), NOW),
      ).rejects.toThrow();

      expect(urls).not.toContain('https://baska-site.example/00003');
    });
  });
});
