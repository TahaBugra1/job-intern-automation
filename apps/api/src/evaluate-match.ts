import type { Condition } from './campaign-input.js';
import { simplify } from './office-key.js';
import type { CompanyRecord } from './sample-company-source.js';

type Attributes = CompanyRecord['attributes'];
type Value = NonNullable<Attributes[string]>;

export interface CompanyFacts {
  sector: string;
  // What a source calls the company, when its sector only follows from that. It can be
  // wrong, so the match needs verification.
  category?: string;
  // Of all offices.
  cities: readonly string[];
  // One entry per source, because sources may disagree.
  attributes: readonly Attributes[];
  identityKnown: boolean;
  identityConflict: boolean;
}

export type MatchReason =
  | { type: 'city'; value: string }
  | { type: 'sector'; value: string; category?: string }
  | { type: 'condition'; condition: Condition; value: Value };

export interface Match {
  matchReasons: MatchReason[];
  // The values are what the sources said: nothing, or answers that contradict each other.
  unknownConditions: { condition: Condition; values: Value[] }[];
  verificationRequired: boolean;
}

// Returns null when the company does not fit the campaign.
export function evaluateMatch(
  campaign: {
    cities: readonly string[];
    sectors: readonly string[];
    conditions: readonly Condition[];
  },
  company: CompanyFacts,
): Match | null {
  const { category } = company;
  const cities = namedIn(campaign.cities, company.cities);
  const sectors = namedIn(campaign.sectors, [company.sector]);
  if (cities.length === 0 || sectors.length === 0) return null;

  const match: Match = {
    matchReasons: [
      ...cities.map((value) => ({ type: 'city' as const, value })),
      ...sectors.map((value) => ({
        type: 'sector' as const,
        value,
        ...(category && { category }),
      })),
    ],
    unknownConditions: [],
    verificationRequired:
      !company.identityKnown ||
      company.identityConflict ||
      category !== undefined,
  };
  for (const condition of campaign.conditions) {
    const values = knownValues(company.attributes, condition.key);
    const met = values.length === 1 ? isMet(condition, values[0]) : undefined;
    if (met === undefined) {
      match.unknownConditions.push({ condition, values });
      match.verificationRequired ||= condition.required;
    } else if (met) {
      match.matchReasons.push({
        type: 'condition',
        condition,
        value: values[0],
      });
    } else if (condition.required) {
      return null;
    }
  }
  return match;
}

// The wanted names that occur among the given ones, however they are spelled.
function namedIn(
  wanted: readonly string[],
  names: readonly string[],
): string[] {
  const simplified = new Set(names.map(simplify));
  return wanted.filter((name) => simplified.has(simplify(name)));
}

// The different values that sources know. 0 and false are values, null and a missing
// key are not.
function knownValues(sources: readonly Attributes[], key: string): Value[] {
  const values = new Set(sources.map((attributes) => attributes[key]));
  return [...values].filter((value) => value !== null && value !== undefined);
}

// Undefined when the value is of a kind that cannot be compared.
function isMet(condition: Condition, value: Value): boolean | undefined {
  if (condition.operator === 'gte') {
    return typeof value === 'number' ? value >= condition.value : undefined;
  }
  return typeof value === 'boolean' ? value === condition.value : undefined;
}
