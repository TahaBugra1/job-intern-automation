import { createCampaignSchema } from './campaign-input.js';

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
const refused = (input: unknown) =>
  createCampaignSchema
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
