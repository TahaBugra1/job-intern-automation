import { zstdDecompressSync } from 'node:zlib';
import { parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { z } from 'zod';
import { text } from './campaign-input.js';
import type { PrismaClient } from './generated/prisma/client.js';
import type { LimitedDownload } from './limited-download.js';
import { simplify } from './office-key.js';
import type { CompanyRecord } from './sample-company-source.js';

// Overture Places is published once a month as a few large Parquet files. A catalogue
// says which part of the world each file covers, and every file says where in it the
// places of an area are. So only a small part of the data has to be downloaded.
const CATALOGUE = 'https://stac.overturemaps.org/';
const FILES =
  'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/';

const SOURCE = 'overture';

// What Overture calls the companies of the sector Yazılım.
const CATEGORIES = ['software_development', 'information_technology_company'];

// The rectangle around the province, in degrees. It also covers parts of the provinces
// next to it, so the address decides.
const ANKARA = { west: 30.8, south: 38.6, east: 34.1, north: 40.8 };
// The province and its districts, as simplify() writes them.
const ANKARA_NAMES = new Set(
  `ankara akyurt altindag ayas bala beypazari camlidere cankaya cubuk elmadag etimesgut
  evren golbasi gudul haymana kahramankazan kazan kalecik kecioren kizilcahamam mamak
  nallihan polatli pursaklar sereflikochisar sincan yenimahalle`.split(/\s+/),
);

// A page there is no website of the company.
const PROFILES =
  /(^|\.)((facebook|instagram|linkedin|twitter|x|youtube|whatsapp)\.com|wa\.me|t\.me|linktr\.ee)$/;

const latestSchema = z.object({ latest: z.string().regex(/^[\d.-]+$/) });
const collectionSchema = z.object({
  links: z.array(z.object({ rel: z.string(), href: z.string() })),
});
const itemLinkSchema = z.string().startsWith(CATALOGUE);
const itemSchema = z.object({
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  assets: z.object({
    aws: z.object({
      href: z.string().startsWith(FILES),
      'file:size': z.int().positive(),
    }),
  }),
});

const optionalText = text.nullish().catch(null);
const placeSchema = z.object({
  id: z.uuid(),
  names: z.object({ primary: text }),
  taxonomy: z.object({ primary: text }),
  confidence: z.number(),
  websites: z.array(z.string()).nullish(),
  addresses: z
    .array(z.object({ freeform: optionalText, locality: optionalText }))
    .nullish(),
  // The first one is about the whole record, the others about single fields.
  sources: z
    .array(
      z.object({
        dataset: text,
        license: optionalText,
        update_time: optionalText,
      }),
    )
    .min(1),
  bbox: z.object({ xmin: z.number(), ymin: z.number() }),
});
type Place = z.infer<typeof placeSchema>;

// Replaces the companies of the last import, or changes nothing when anything fails.
export async function importOverture(
  prisma: PrismaClient,
  download: LimitedDownload,
) {
  // Fails here, not after the download, when there is nothing to store them in.
  await prisma.sourceImport.count();
  const { release, records, unusable } = await readOverture(download);
  const latest = { records: records.map((record) => ({ ...record })) };
  await prisma.sourceImport.upsert({
    where: { source: SOURCE },
    create: { source: SOURCE, ...latest },
    update: latest,
  });
  return { release, imported: records.length, unusable };
}

// Returns the software companies of Ankara in the latest release, the most promising ones
// first. Fails when there are none, because then the source must have changed.
export async function readOverture(
  download: LimitedDownload,
  now = new Date(),
) {
  const { latest: release } = latestSchema.parse(
    await download.json(`${CATALOGUE}catalog.json`),
  );
  const places: Place[] = [];
  let unusable = 0;
  for (const { href, size } of await findFiles(download, release)) {
    for await (const row of readRows(download, href, size)) {
      const { data: place } = placeSchema.safeParse(row);
      if (!place) unusable += 1;
      else if (isInAnkara(place)) places.push(place);
    }
  }
  if (places.length === 0) {
    throw new Error(`No usable record in the release ${release}`);
  }
  places.sort(
    (a, b) =>
      Number(!website(a)) - Number(!website(b)) ||
      b.confidence - a.confidence ||
      a.id.localeCompare(b.id),
  );
  return {
    release,
    records: places.map((place) => toRecord(place, release, now)),
    unusable,
  };
}

async function findFiles(download: LimitedDownload, release: string) {
  const { links } = collectionSchema.parse(
    await download.json(`${CATALOGUE}${release}/places/place/collection.json`),
  );
  const items = await Promise.all(
    links
      .filter(({ rel }) => rel === 'item')
      .map(({ href }) => download.json(itemLinkSchema.parse(href))),
  );
  return items
    .map((item) => itemSchema.parse(item))
    .filter(
      ({ bbox: [west, south, east, north] }) =>
        west <= ANKARA.east &&
        east >= ANKARA.west &&
        south <= ANKARA.north &&
        north >= ANKARA.south,
    )
    .map(({ assets: { aws } }) => ({ href: aws.href, size: aws['file:size'] }));
}

async function* readRows(
  download: LimitedDownload,
  href: string,
  size: number,
): AsyncGenerator<unknown> {
  const file = {
    byteLength: size,
    slice: (start: number, end = size) => download.range(href, start, end),
  };
  const metadata = await parquetMetadataAsync(file);
  let rowStart = 0;
  // One group of rows after the other, so that only a few requests run at a time. Nothing
  // is downloaded of a group whose own summary says that it cannot fit.
  for (const { num_rows } of metadata.row_groups) {
    const rowEnd = rowStart + Number(num_rows);
    yield* await parquetReadObjects({
      file,
      metadata,
      rowStart,
      rowEnd,
      columns: Object.keys(placeSchema.shape),
      filter: {
        'bbox.xmin': { $gte: ANKARA.west, $lte: ANKARA.east },
        'bbox.ymin': { $gte: ANKARA.south, $lte: ANKARA.north },
        'taxonomy.primary': { $in: CATEGORIES },
      },
      compressors: { ZSTD: (bytes) => zstdDecompressSync(bytes) },
    });
    rowStart = rowEnd;
  }
}

function isInAnkara({ addresses }: Place): boolean {
  return simplify(addresses?.[0]?.locality ?? '')
    .split(' ')
    .some((word) => ANKARA_NAMES.has(word));
}

function toRecord(place: Place, release: string, now: Date): CompanyRecord {
  const { id, names, taxonomy, bbox, sources } = place;
  const [{ dataset, license, update_time }] = sources;
  const position = [bbox.ymin, bbox.xmin].map((x) => Number(x.toFixed(5)));
  return {
    source: SOURCE,
    externalRecordId: id,
    name: names.primary,
    sector: 'Yazılım',
    // Overture's id only names its own record.
    identifier: null,
    offices: [{ city: 'Ankara', address: address(place) }],
    // Not documented, but it opens the record on Overture's own map.
    url: `https://explore.overturemaps.org/?mode=inspect&feature=places.place.${id}#18/${position.join('/')}`,
    checkedAt: now.toISOString(),
    attributes: {},
    listing: {
      release,
      category: taxonomy.primary,
      website: website(place),
      provider: dataset,
      license: license ?? null,
      updatedOn: /^\d{4}-\d{2}-\d{2}/.exec(update_time ?? '')?.[0] ?? null,
    },
  };
}

function website({ websites }: Place): string | null {
  const own = websites?.find((address) => {
    const url = URL.parse(address);
    return url && /^https?:$/.test(url.protocol) && !PROFILES.test(url.host);
  });
  return own ?? null;
}

// The street with the district, unless the street already names it.
function address({ addresses }: Place): string | null {
  const { freeform, locality } = addresses?.[0] ?? {};
  const known = simplify(`ankara ${freeform ?? ''}`);
  const parts = [
    freeform,
    known.includes(simplify(locality ?? '')) ? null : locality,
  ];
  return parts.filter(Boolean).join(', ') || null;
}
