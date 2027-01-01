import type { z } from 'zod';
import { assessmentSchema, createCampaignSchema } from './campaign-input.js';

const campaign = {
  name: 'Uzun dönem staj',
  cities: ['İstanbul', 'Ankara'],
  sectors: ['Yazılım'],
};
const tenEngineers = {
  key: 'engineerCount',
  operator: 'gte',
  value: 10,
  required: true,
};

// The fields that are refused, or undefined when the input is accepted.
const refused = (input: unknown, schema: z.ZodType = createCampaignSchema) =>
  schema
    .safeParse(input)
    .error?.issues.flatMap((issue) =>
      issue.code === 'unrecognized_keys' ? issue.keys : issue.path.join('.'),
    );

describe('createCampaignSchema', () => {
  it('needs only a name, a city and a sector', () => {
    expect(createCampaignSchema.parse(campaign)).toEqual({
      ...campaign,
      conditions: [],
    });
  });

  it('trims texts and keeps everything else as given', () => {
    const jobPosting = {
      key: 'hasJobPosting',
      operator: 'eq',
      value: false,
      required: false,
    };

    expect(
      createCampaignSchema.parse({
        name: ' Uzun dönem staj ',
        cities: ['İstanbul ', ' Ankara'],
        sectors: [' Yazılım'],
        conditions: [{ ...tenEngineers, key: ' engineerCount ' }, jobPosting],
        resultLimit: 1,
      }),
    ).toEqual({
      ...campaign,
      conditions: [tenEngineers, jobPosting],
      resultLimit: 1,
    });
  });

  it.each([
    ['no name', { name: undefined }, 'name'],
    ['a blank name', { name: ' ' }, 'name'],
    ['no city list', { cities: undefined }, 'cities'],
    ['an empty city list', { cities: [] }, 'cities'],
    ['a city outside a list', { cities: 'Ankara' }, 'cities'],
    ['a blank city', { cities: ['Ankara', ' '] }, 'cities.1'],
    ['a city that is not a text', { cities: [6] }, 'cities.0'],
    ['no sector list', { sectors: undefined }, 'sectors'],
    ['an empty sector list', { sectors: [] }, 'sectors'],
    ['a blank sector', { sectors: [''] }, 'sectors.0'],
    ['a limit of 0', { resultLimit: 0 }, 'resultLimit'],
    ['a limit with a fraction', { resultLimit: 1.5 }, 'resultLimit'],
    ['a limit written as text', { resultLimit: '10' }, 'resultLimit'],
    ['a limit of 101', { resultLimit: 101 }, 'resultLimit'],
    ['a misspelled field', { resultLimt: 10 }, 'resultLimt'],
    ['a NUL character', { name: 'a\0b' }, 'name'],
    ['half a surrogate pair', { cities: ['a\ud800'] }, 'cities.0'],
    ['an unknown source', { source: 'linkedin' }, 'source'],
  ])('refuses %s', (_, change, field) => {
    expect(refused({ ...campaign, ...change })).toEqual([field]);
  });

  it.each([
    ['a blank key', { key: ' ' }, 'conditions.0.key'],
    ['no required flag', { required: undefined }, 'conditions.0.required'],
    ['an unknown operator', { operator: 'lt' }, 'conditions.0.operator'],
    ['a text for gte', { value: '10' }, 'conditions.0.value'],
    ['yes or no for gte', { value: true }, 'conditions.0.value'],
    ['a number for eq', { operator: 'eq', value: 1 }, 'conditions.0.value'],
    ['a misspelled field', { requird: true }, 'requird'],
  ])('refuses a condition with %s', (_, change, field) => {
    const conditions = [{ ...tenEngineers, ...change }];

    expect(refused({ ...campaign, conditions })).toEqual([field]);
  });

  describe('with the source overture', () => {
    const overture = { ...campaign, source: 'overture', cities: ['Ankara'] };

    it('accepts Ankara and Yazılım, however they are spelled', () => {
      const spelled = { cities: ['ANKARA', 'ankara'], sectors: ['YAZILIM'] };

      expect(refused(overture)).toBeUndefined();
      expect(refused({ ...overture, ...spelled })).toBeUndefined();
    });

    // Nothing else is imported, so a search would seem to find no such company.
    it.each([
      ['another city', { cities: ['İstanbul'] }],
      ['another city besides Ankara', { cities: ['Ankara', 'İstanbul'] }],
      ['another sector besides Yazılım', { sectors: ['Yazılım', 'Lojistik'] }],
    ])('refuses %s', (_, change) => {
      expect(refused({ ...overture, ...change })).toEqual(['source']);
    });
  });
});

describe('assessmentSchema', () => {
  const assessment = {
    decision: 'suitable',
    evidenceUrl: 'https://www.ornek.example/hakkimizda',
    note: 'Sitede yazılım geliştirdiği yazıyor.',
  };

  it.each(['suitable', 'unsuitable', 'undecided'])(
    'accepts the decision %s',
    (decision) => {
      const input = { ...assessment, decision };

      expect(assessmentSchema.parse(input)).toEqual(input);
    },
  );

  it.each(['suitable', 'unsuitable'])(
    'needs an address for the decision %s, but no note',
    (decision) => {
      const input = { decision, evidenceUrl: assessment.evidenceUrl };

      expect(assessmentSchema.parse(input)).toEqual({ ...input, note: null });
      expect(refused({ decision }, assessmentSchema)).toEqual(['evidenceUrl']);
    },
  );

  it('needs nothing else for the decision undecided', () => {
    const input = { decision: 'undecided', evidenceUrl: null, note: null };

    expect(assessmentSchema.parse(input)).toEqual(input);
    expect(assessmentSchema.parse({ decision: 'undecided' })).toEqual(input);
  });

  it('trims texts and keeps everything else as given', () => {
    const evidenceUrl = 'HTTP://www.örnek.example/hakkımızda?a=1&b=ü#ekip';
    const note = 'a'.repeat(500);

    expect(
      assessmentSchema.parse({
        ...assessment,
        evidenceUrl: ` ${evidenceUrl}\n`,
        note: ` ${note} `,
      }),
    ).toEqual({ ...assessment, evidenceUrl, note });
  });

  it.each([
    ['no decision', { decision: undefined }, 'decision'],
    ['an unknown decision', { decision: 'verified' }, 'decision'],
    ['a blank address', { evidenceUrl: ' ' }, 'evidenceUrl'],
    ['a text as address', { evidenceUrl: 'sitesi' }, 'evidenceUrl'],
    ['no https://', { evidenceUrl: 'www.ornek.example' }, 'evidenceUrl'],
    ['a script', { evidenceUrl: 'javascript:alert(1)' }, 'evidenceUrl'],
    ['a file', { evidenceUrl: 'file:///C:/ornek.example' }, 'evidenceUrl'],
    ['no domain', { evidenceUrl: 'https://ornek/' }, 'evidenceUrl'],
    [
      'more than the address',
      { evidenceUrl: 'https://ornek.example/ekip sayfası' },
      'evidenceUrl',
    ],
    [
      'a NUL character in the address',
      { evidenceUrl: 'https://ornek.example/\0' },
      'evidenceUrl',
    ],
    ['a blank note', { note: ' \n ' }, 'note'],
    ['a note that is not short', { note: 'a'.repeat(501) }, 'note'],
    ['a NUL character in the note', { note: 'a\0b' }, 'note'],
    ['a time of its own', { reviewedAt: '2026-01-01' }, 'reviewedAt'],
  ])('refuses %s, whatever the decision', (_, change, field) => {
    for (const decision of ['suitable', 'undecided']) {
      const input = { ...assessment, decision, ...change };

      expect(refused(input, assessmentSchema)).toEqual([field]);
    }
  });
});
