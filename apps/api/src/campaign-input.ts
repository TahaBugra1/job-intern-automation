import { z } from 'zod';
import { simplify } from './office-key.js';

// The web app imports types from here, so keep NestJS and Prisma out.

export const text = z
  .string()
  .trim()
  .min(1)
  // PostgreSQL stores neither NUL characters nor halves of surrogate pairs.
  .regex(/^[^\0\p{Cs}]*$/u, 'Contains a character that cannot be stored');

const common = { key: text, required: z.boolean() };
const condition = z.discriminatedUnion('operator', [
  z.strictObject({ ...common, operator: z.literal('gte'), value: z.number() }),
  z.strictObject({ ...common, operator: z.literal('eq'), value: z.boolean() }),
]);
export type Condition = z.infer<typeof condition>;

export const createCampaignSchema = z
  // Strict, so a misspelled field is reported instead of ignored.
  .strictObject({
    name: text,
    cities: z.array(text).min(1),
    sectors: z.array(text).min(1),
    conditions: z.array(condition).default([]),
    // The database fills in the default of 25.
    resultLimit: z.int().min(1).max(100).optional(),
    // Here the default is the sample.
    source: z.enum(['sample', 'overture']).optional(),
  })
  // Anything else is not imported yet, so a search would seem to find no such company.
  .refine(
    ({ source, cities, sectors }) =>
      source !== 'overture' ||
      (cities.every((city) => simplify(city) === 'ankara') &&
        sectors.every((sector) => simplify(sector) === 'yazilim')),
    {
      path: ['source'],
      message: 'overture has only the city Ankara and the sector Yazılım',
    },
  );
export type CreateCampaign = z.infer<typeof createCampaignSchema>;

export const shortlistSchema = z.strictObject({
  companyIds: z.array(z.uuid()),
});
export type Shortlist = z.infer<typeof shortlistSchema>;

export const assessmentSchema = z
  .strictObject({
    decision: z.enum(['suitable', 'unsuitable', 'undecided']),
    // httpUrl() would accept a space after the domain.
    evidenceUrl: text
      .regex(/^\S*$/, 'Contains a space')
      .pipe(z.httpUrl())
      .nullable()
      .default(null),
    note: text.max(500).nullable().default(null),
  })
  // A decision without its basis would look like a fact. Someone who found no page at all
  // can still leave the company undecided.
  .refine(
    ({ decision, evidenceUrl }) =>
      decision === 'undecided' || evidenceUrl !== null,
    {
      path: ['evidenceUrl'],
      message: 'Required unless the decision is undecided',
    },
  );
export type Assessment = z.infer<typeof assessmentSchema>;
