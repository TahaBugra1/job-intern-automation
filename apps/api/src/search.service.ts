import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Condition } from './campaign-input.js';
import { evaluateMatch, type Match } from './evaluate-match.js';
import { type Campaign, Prisma } from './generated/prisma/client.js';
import { officeKey } from './office-key.js';
import { categoryRank } from './overture-places.js';
import { findPossibleDuplicates } from './possible-duplicates.js';
import { PrismaService } from './prisma.service.js';
import { resolveIdentity } from './resolve-identity.js';
import {
  type CompanyRecord,
  SampleCompanySource,
} from './sample-company-source.js';
import { selectNewResults } from './select-new-results.js';

// Any number that nothing else in this database uses for an advisory lock.
const SEARCH_LOCK_KEY = 1;

type Identifier = NonNullable<CompanyRecord['identifier']>;

export interface IdentityConflict {
  source: string;
  externalRecordId: string;
  // The company that keeps the record.
  companyId: string;
  currentIdentifier: Identifier | null;
  incomingIdentifier: Identifier;
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly source: SampleCompanySource,
  ) {}

  async search(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const imported = campaign.source !== 'sample';
    // Before the transaction, which would otherwise stay open while the source answers.
    const records = imported
      ? await this.readImport(campaign.source)
      : await this.readSource();
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // Held until the transaction ends. Companies are shared by all campaigns, so
          // without it two searches could miss the same company and both create it.
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${SEARCH_LOCK_KEY})::text`;
          return imported
            ? storeNext(tx, campaign, records)
            : store(tx, campaign, records);
        },
        // Includes the time that other searches need first.
        { maxWait: 10_000, timeout: 10_000 },
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Searches take turns, so something else has written the same rows meanwhile.
      this.logger.error('A search was rolled back', error.stack);
      throw new ConflictException('The data changed during the search');
    }
  }

  private async readSource() {
    try {
      return await this.source.findAll();
    } catch (error) {
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error('The company source failed', stack);
      throw new BadGatewayException('The company source failed');
    }
  }

  private async readImport(source: string) {
    const last = await this.prisma.sourceImport.findUnique({
      where: { source },
    });
    if (!last) {
      throw new ConflictException(
        'No companies have been imported yet, see README.md',
      );
    }
    return last.records as unknown as CompanyRecord[];
  }

  async results(campaignId: string, { onlyShortlisted = false } = {}) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        results: {
          orderBy: { companyId: 'asc' },
          include: {
            shortlistItem: true,
            assessment: { omit: { campaignId: true, companyId: true } },
            company: {
              select: {
                id: true,
                name: true,
                sector: true,
                identifierScheme: true,
                offices: {
                  select: { city: true, address: true },
                  orderBy: { officeKey: 'asc' },
                },
                sourceRecords: {
                  select: {
                    source: true,
                    externalRecordId: true,
                    url: true,
                    checkedAt: true,
                    raw: true,
                    conflicts: true,
                  },
                  orderBy: [{ source: 'asc' }, { externalRecordId: 'asc' }],
                },
              },
            },
          },
        },
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const duplicates = findPossibleDuplicates(
      campaign.results.map(({ company: { id, name, sourceRecords } }) => ({
        id,
        name,
        website: listingIn(sourceRecords)?.website ?? null,
      })),
    );
    const all = campaign.results.map((result) => {
      const { identifierScheme, offices, sourceRecords, ...company } =
        result.company;
      // Looked up now, because the result may be older than the conflict.
      const identityConflict = hasConflict(sourceRecords);
      return {
        company,
        offices,
        sources: sourceRecords.map((record) => {
          const { source, externalRecordId, url, checkedAt } = record;
          const listing = listingOf(record);
          return {
            source,
            url,
            checkedAt,
            listing: listing && { recordId: externalRecordId, ...listing },
          };
        }),
        matchReasons: result.matchReasons,
        unknownConditions: result.unknownConditions,
        verificationRequired: result.verificationRequired || identityConflict,
        identityKnown: identifierScheme !== null,
        identityConflict,
        possibleDuplicates: duplicates.get(company.id) ?? [],
        shortlisted: result.shortlistItem !== null,
        // Shown as it was saved. It changes nothing above, least of all what is verified.
        assessment: result.assessment ?? undefined,
      };
    });
    const results = all.filter(
      ({ shortlisted }) => shortlisted || !onlyShortlisted,
    );
    // By category, the better sign first, then by name. Not in the query: this database sorts
    // by character code, which puts Ç after Z. Namesakes stay in the order of their ids.
    results.sort(
      (a, b) =>
        categoryRank(categoryOf(a)) - categoryRank(categoryOf(b)) ||
        a.company.name.localeCompare(b.company.name, 'tr'),
    );
    return { total: results.length, results };
  }
}

// An import can have many more companies than one search may add, so only the next ones are
// stored. All of them fit: createCampaignSchema refuses what the import does not cover.
async function storeNext(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  records: readonly CompanyRecord[],
) {
  const { source, resultLimit } = campaign;
  const present = await tx.sourceRecord.findMany({
    where: {
      source,
      company: { campaignResults: { some: { campaignId: campaign.id } } },
    },
    select: { externalRecordId: true },
  });
  const { selected, ...counts } = selectNewResults(
    new Set(records.map(({ externalRecordId }) => externalRecordId)),
    new Set(present.map(({ externalRecordId }) => externalRecordId)),
    resultLimit,
  );
  const next = records.filter(({ externalRecordId }) =>
    selected.includes(externalRecordId),
  );
  const stored = await store(tx, campaign, next);
  return { ...stored, matchedTotal: records.length, ...counts };
}

async function store(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  records: readonly CompanyRecord[],
) {
  // One entry per company, in the order of the source.
  const companyIds = new Set<string>();
  const conflicts: IdentityConflict[] = [];
  for (const record of records) {
    const { companyId, newConflict } = await storeRecord(tx, record);
    companyIds.add(companyId);
    if (newConflict) conflicts.push(newConflict);
  }

  const matches = await findMatches(tx, campaign, [...companyIds]);

  const present = await tx.campaignResult.findMany({
    where: { campaignId: campaign.id },
    select: { companyId: true },
  });
  const { selected, alreadyPresent, limitReached } = selectNewResults(
    new Set([...companyIds].filter((id) => matches.has(id))),
    new Set(present.map(({ companyId }) => companyId)),
    campaign.resultLimit,
  );
  const { count: added } = await tx.campaignResult.createMany({
    data: [...matches]
      .filter(([companyId]) => selected.includes(companyId))
      .map(([companyId, match]) => ({
        campaignId: campaign.id,
        companyId,
        ...match,
      })),
    skipDuplicates: true,
  });
  return {
    matchedTotal: matches.size,
    alreadyPresent,
    added,
    limit: campaign.resultLimit,
    limitReached,
    conflicts,
    source: campaign.source,
  };
}

// Also says which company the record belongs to.
async function storeRecord(
  tx: Prisma.TransactionClient,
  record: CompanyRecord,
): Promise<{ companyId: string; newConflict?: IdentityConflict }> {
  const { source, externalRecordId } = record;
  const known = await tx.sourceRecord.findUnique({
    where: { source_externalRecordId: { source, externalRecordId } },
  });
  const candidates =
    !known && record.identifier
      ? await tx.company.findMany({
          where: {
            identifierScheme: record.identifier.scheme,
            identifierValue: record.identifier.value,
          },
        })
      : [];
  const resolution = resolveIdentity(record, known, candidates);
  // Not record.identifier, which may be blank.
  const { identifier } = resolution;

  if (known && identifier && resolution.conflict) {
    // The rest of the record may be about another company, so none of it is stored.
    const { count } = await tx.sourceRecordIdentityConflict.createMany({
      data: [
        {
          sourceRecordPk: known.id,
          incomingScheme: identifier.scheme,
          incomingValue: identifier.value,
        },
      ],
      skipDuplicates: true,
    });
    const { companyId, identifierScheme, identifierValue } = known;
    const conflict = {
      source,
      externalRecordId,
      companyId,
      currentIdentifier:
        identifierScheme !== null && identifierValue !== null
          ? { scheme: identifierScheme, value: identifierValue }
          : null,
      incomingIdentifier: identifier,
    };
    return { companyId, newConflict: count > 0 ? conflict : undefined };
  }

  const identity = {
    identifierScheme: identifier?.scheme,
    identifierValue: identifier?.value,
  };
  const companyId =
    resolution.companyId ??
    (
      await tx.company.create({
        data: { name: record.name, sector: record.sector, ...identity },
      })
    ).id;
  const latest = {
    url: record.url,
    checkedAt: new Date(record.checkedAt),
    raw: { ...record },
  };
  if (known) {
    await tx.sourceRecord.update({ where: { id: known.id }, data: latest });
  } else {
    await tx.sourceRecord.create({
      data: { companyId, source, externalRecordId, ...identity, ...latest },
    });
  }
  await tx.office.createMany({
    data: record.offices.map((office) => ({
      companyId,
      ...office,
      officeKey: officeKey(office),
    })),
    skipDuplicates: true,
  });
  return { companyId };
}

// Judges by all that is stored about the companies, not only by what this search found.
async function findMatches(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  companyIds: string[],
): Promise<Map<string, Match>> {
  const companies = await tx.company.findMany({
    where: { id: { in: companyIds } },
    include: { offices: true, sourceRecords: { include: { conflicts: true } } },
  });
  // Checked when the campaign was created.
  const conditions = campaign.conditions as unknown as Condition[];

  const matches = new Map<string, Match>();
  for (const { id, sector, offices, sourceRecords, ...company } of companies) {
    const match = evaluateMatch(
      { ...campaign, conditions },
      {
        sector,
        category: listingIn(sourceRecords)?.category,
        cities: offices.map(({ city }) => city),
        attributes: sourceRecords.map(
          ({ raw }) => (raw as unknown as CompanyRecord).attributes,
        ),
        identityKnown: company.identifierValue !== null,
        identityConflict: hasConflict(sourceRecords),
      },
    );
    if (match) matches.set(id, match);
  }
  return matches;
}

const listingOf = ({ raw }: { raw: Prisma.JsonValue }) =>
  (raw as unknown as CompanyRecord).listing;

// At most one of them has a listing, because imported records have no identity to merge
// them by.
const listingIn = (sourceRecords: readonly { raw: Prisma.JsonValue }[]) =>
  sourceRecords.map(listingOf).find(Boolean);

const categoryOf = (result: {
  sources: readonly { listing?: { category: string } }[];
}) => result.sources.find(({ listing }) => listing)?.listing?.category;

function hasConflict(sourceRecords: readonly { conflicts: unknown[] }[]) {
  return sourceRecords.some(({ conflicts }) => conflicts.length > 0);
}

function isUniqueViolation(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}
