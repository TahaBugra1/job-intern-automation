import {
  type CompanyRecord,
  SampleCompanySource,
} from './sample-company-source.js';

describe('SampleCompanySource', async () => {
  const records = await new SampleCompanySource().findAll();

  it('lists one company under two spellings, sources and cities', () => {
    const sameCompany = records.filter(
      ({ identifier }) => identifier?.value === '1001',
    );

    expect(sameCompany).toMatchObject([
      {
        source: 'kaynak-a',
        name: 'Örnek Yazılım A.Ş.',
        offices: [{ city: 'İstanbul' }],
      },
      {
        source: 'kaynak-b',
        name: 'ÖRNEK YAZILIM ANONİM ŞİRKETİ',
        offices: [{ city: 'Ankara' }],
      },
    ]);
  });

  it('lists a namesake with a different identity', () => {
    const identities = records
      .filter(({ name }) => name.startsWith('Örnek Yazılım '))
      .map(({ identifier }) => identifier?.value);

    expect(identities).toEqual(['1001', '2002']);
  });

  // One record per case, so that later a result has only one possible reason.
  it.each<[string, string, (record: CompanyRecord) => boolean]>([
    ['b-2', 'no identity', ({ identifier }) => identifier === null],
    [
      'a-3',
      'no job posting',
      ({ attributes }) => attributes.hasJobPosting === false,
    ],
    [
      'a-4',
      'an unknown engineer count',
      ({ attributes }) => attributes.engineerCount === null,
    ],
    [
      'b-3',
      'no office in İstanbul or Ankara',
      ({ offices }) =>
        offices.every(({ city }) => !['İstanbul', 'Ankara'].includes(city)),
    ],
    ['b-4', 'another sector', ({ sector }) => sector !== 'Yazılım'],
  ])('has only record %s with %s', (id, _, matches) => {
    const ids = records.filter(matches).map((r) => r.externalRecordId);

    expect(ids).toEqual([id]);
  });

  it('gives every record its own source and id', () => {
    const keys = records.map((r) => `${r.source}/${r.externalRecordId}`);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives every record an .example link and a UTC check time', () => {
    for (const { url, checkedAt } of records) {
      expect(new URL(url).hostname).toMatch(/\.example$/);
      expect(Date.parse(checkedAt)).not.toBeNaN();
      // Without the Z, the date would be read as local time.
      expect(checkedAt).toMatch(/Z$/);
    }
  });

  it('returns only the records it was given', async () => {
    const [first] = records;

    expect(await new SampleCompanySource([first]).findAll()).toEqual([first]);
  });
});
