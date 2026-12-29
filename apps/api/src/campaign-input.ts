import { z } from 'zod';

// The web app is meant to use these rules too, so keep NestJS and Prisma out of here.

const text = z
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

// Strict, so a misspelled field is reported instead of ignored.
export const createCampaignSchema = z.strictObject({
  name: text,
  cities: z.array(text).min(1),
  sectors: z.array(text).min(1),
  conditions: z.array(condition).default([]),
  // The database fills in the default of 25.
  resultLimit: z.int().min(1).max(100).optional(),
});
export type CreateCampaign = z.infer<typeof createCampaignSchema>;

export const shortlistSchema = z.strictObject({
  companyIds: z.array(z.uuid()),
});
export type Shortlist = z.infer<typeof shortlistSchema>;
