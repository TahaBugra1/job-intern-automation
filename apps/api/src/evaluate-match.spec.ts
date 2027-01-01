import type { Condition } from './campaign-input.js';
import { type CompanyFacts, evaluateMatch } from './evaluate-match.js';
import { SampleCompanySource } from './sample-company-source.js';

const tenEngineers: Condition = {
  key: 'engineerCount',
  operator: 'gte',
  value: 10,
  required: true,
};
const jobPosting = (value: boolean): Condition => ({
  key: 'hasJobPosting',
  operator: 'eq',
  value,
  required: true,
});
const optional = (condition: Condition): Condition => ({
  ...condition,
  required: false,
});

const campaign = (...conditions: Condition[]) => ({
  cities: ['İstanbul', 'Ankara'],
  sectors: ['Yazılım'],
  conditions,
});

// Fits the campaign, and nothing about it is unclear.
const company = (facts: Partial<CompanyFacts> = {}): CompanyFacts => ({
  sector: 'Yazılım',
  cities: ['İstanbul'],
  attributes: [],
  identityKnown: true,
  identityConflict: false,
  ...facts,
});

// One entry per source.
const engineers = (...counts: (number | string | null)[]) =>
  company({ attributes: counts.map((engineerCount) => ({ engineerCount })) });
const postings = (...values: (boolean | string | null)[]) =>
  company({ attributes: values.map((hasJobPosting) => ({ hasJobPosting })) });

describe('evaluateMatch', () => {
  it('names the cities, the sector and the met conditions as reasons', () => {
    const facts = company({
      cities: ['Ankara', 'İzmir', 'İstanbul'],
      attributes: [{ engineerCount: 40 }],
    });

    expect(evaluateMatch(campaign(tenEngineers), facts)).toEqual({
      matchReasons: [
        { type: 'city', value: 'İstanbul' },
        { type: 'city', value: 'Ankara' },
        { type: 'sector', value: 'Yazılım' },
        { type: 'condition', condition: tenEngineers, value: 40 },
      ],
      unknownConditions: [],
      verificationRequired: false,
    });
  });

  // Overture calls a producer of rubber parts an IT company.
  it('takes no sector for certain that only follows from the category of a source', () => {
    const category = 'information_technology_company';

    expect(evaluateMatch(campaign(), company({ category }))).toEqual({
      matchReasons: [
        { type: 'city', value: 'İstanbul' },
        { type: 'sector', value: 'Yazılım', category },
      ],
      unknownConditions: [],
      verificationRequired: true,
    });
  });

  it('finds a city and a sector in any spelling', () => {
    const typed = {
      cities: ['istanbul'],
      sectors: ['YAZILIM'],
      conditions: [],
    };
    const facts = company({ cities: ['İSTANBUL '], sector: 'yazılım' });

    expect(evaluateMatch(typed, facts)?.matchReasons).toEqual([
      { type: 'city', value: 'istanbul' },
      { type: 'sector', value: 'YAZILIM' },
    ]);
  });

  it.each([
    ['offices only in another city', { cities: ['İzmir'] }],
    ['no office', { cities: [] }],
    ['another sector', { sector: 'Lojistik' }],
  ])('drops a company with %s', (_, facts) => {
    expect(evaluateMatch(campaign(), company(facts))).toBeNull();
  });

  describe('with a required condition', () => {
    it.each([
      ['40 and 40', tenEngineers, engineers(40, 40), 40],
      ['40 and unknown', tenEngineers, engineers(40, null), 40],
      ['unknown and 40', tenEngineers, engineers(null, 40), 40],
      ['exactly the wanted 10', tenEngineers, engineers(10), 10],
      ['no and unknown', jobPosting(false), postings(false, null), false],
    ])('uses the known value of %s', (_, condition, facts, value) => {
      const match = evaluateMatch(campaign(condition), facts);

      expect(match?.matchReasons).toContainEqual({
        type: 'condition',
        condition,
        value,
      });
      expect(match).toMatchObject({
        unknownConditions: [],
        verificationRequired: false,
      });
    });

    it.each([
      ['9', tenEngineers, engineers(9)],
      ['0 and unknown', tenEngineers, engineers(0, null)],
      ['no and unknown', jobPosting(true), postings(false, null)],
    ])('drops a company that fails it with %s', (_, condition, facts) => {
      expect(evaluateMatch(campaign(condition), facts)).toBeNull();
    });

    it.each([
      ['40 and 25', tenEngineers, engineers(40, 25), [40, 25]],
      ['0 and 40', tenEngineers, engineers(0, 40), [0, 40]],
      [
        '40, unknown, 25, 40',
        tenEngineers,
        engineers(40, null, 25, 40),
        [40, 25],
      ],
      ['yes and no', jobPosting(true), postings(true, false), [true, false]],
      ['unknown twice', tenEngineers, engineers(null, null), []],
      ['nothing about it', tenEngineers, company({ attributes: [{}] }), []],
      [
        'a text instead of a number',
        tenEngineers,
        engineers('11-50'),
        ['11-50'],
      ],
      [
        'a text instead of yes or no',
        jobPosting(true),
        postings('var'),
        ['var'],
      ],
    ])('asks for verification for %s', (_, condition, facts, values) => {
      expect(evaluateMatch(campaign(condition), facts)).toMatchObject({
        unknownConditions: [{ condition, values }],
        verificationRequired: true,
      });
    });

    it('drops a company that fails it, whatever else is unknown', () => {
      const facts = engineers(9);
      const unknown = jobPosting(true);

      expect(evaluateMatch(campaign(unknown, tenEngineers), facts)).toBeNull();
      expect(evaluateMatch(campaign(tenEngineers, unknown), facts)).toBeNull();
    });
  });

  describe('with an optional condition', () => {
    const condition = optional(tenEngineers);

    it.each([
      ['40 and 25', engineers(40, 25), [40, 25]],
      ['unknown', engineers(null), []],
    ])('only lists it as unknown for %s', (_, facts, values) => {
      expect(evaluateMatch(campaign(condition), facts)).toMatchObject({
        unknownConditions: [{ condition, values }],
        verificationRequired: false,
      });
    });

    it('keeps a company that fails it, without naming it as a reason', () => {
      expect(evaluateMatch(campaign(condition), engineers(9))).toEqual({
        matchReasons: [
          { type: 'city', value: 'İstanbul' },
          { type: 'sector', value: 'Yazılım' },
        ],
        unknownConditions: [],
        verificationRequired: false,
      });
    });
  });

  it('ignores a contradiction that no condition asks about', () => {
    const facts = company({
      attributes: [
        { engineerCount: 40, hasJobPosting: true },
        { engineerCount: 40, hasJobPosting: false },
      ],
    });

    expect(evaluateMatch(campaign(tenEngineers), facts)).toMatchObject({
      unknownConditions: [],
      verificationRequired: false,
    });
  });

  it.each([
    ['an unknown identity', { identityKnown: false }],
    ['an identity conflict', { identityConflict: true }],
  ])('asks for verification of %s even without conditions', (_, facts) => {
    expect(evaluateMatch(campaign(), company(facts))).toMatchObject({
      unknownConditions: [],
      verificationRequired: true,
    });
  });

  it.each([
    ['a-1', 'fits'],
    ['b-2', 'needs verification'], // no identity
    ['a-3', 'fits'], // no job posting
    ['a-4', 'needs verification'], // unknown engineer count
    ['b-3', 'does not fit'], // another city
    ['b-4', 'does not fit'], // another sector
  ])('decides that sample record %s %s', async (id, expected) => {
    const records = await new SampleCompanySource().findAll();
    const { sector, offices, attributes, identifier } = records.find(
      (record) => record.externalRecordId === id,
    )!;

    const match = evaluateMatch(campaign(tenEngineers), {
      sector,
      cities: offices.map(({ city }) => city),
      attributes: [attributes],
      identityKnown: identifier !== null,
      identityConflict: false,
    });

    const kept = match?.verificationRequired ? 'needs verification' : 'fits';
    expect(match === null ? 'does not fit' : kept).toBe(expected);
  });
});
