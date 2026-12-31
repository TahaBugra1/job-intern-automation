import { randomUUID } from 'node:crypto';
import { zstdCompressSync } from 'node:zlib';
import { parquetMetadata } from 'hyparquet';
import { parquetWriteBuffer, type SchemaElement } from 'hyparquet-writer';

// Answers like Overture's catalogue and file server, but about invented places. Any other
// address is an error, so no test can reach the real service.

export const RELEASE = '2026-01-21.0';
const CATALOGUE = 'https://stac.overturemaps.org';
const FILES = `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/${RELEASE}/theme=places/type=place`;
// The part of the world that each file covers. The first two are as far north or as far
// east as Ankara, but not both.
const AMERICA = [-120.6, 29, -76.2, 45.1];
const AFRICA = [11.2, -34.8, 40.3, 12.5];
const TURKEY = [4.4, 35.1, 45.3, 42.6];

export interface Place {
  id: string;
  confidence: number | null;
  websites: string[] | null;
  emails: string[] | null;
  phones: string[] | null;
  addresses:
    | {
        freeform: string | null;
        locality: string | null;
        region: string | null;
      }[]
    | null;
  names: { primary: string };
  sources: {
    property: string;
    dataset: string;
    license: string | null;
    update_time: string | null;
  }[];
  taxonomy: { primary: string };
  bbox: { xmin: number; xmax: number; ymin: number; ymax: number };
}

// A software company in Ankara.
export const place = (change: Partial<Place> = {}): Place => ({
  id: randomUUID(),
  confidence: 0.9,
  websites: ['https://www.ornek.example/'],
  emails: ['kisi@ornek.example'],
  phones: ['+90 000 000 00 00'],
  addresses: [{ freeform: 'Örnek Cad. 1', locality: 'Çankaya', region: null }],
  names: { primary: 'Örnek Yazılım' },
  sources: [
    {
      property: '',
      dataset: 'meta',
      license: 'CDLA-Permissive-2.0',
      update_time: '2026-01-12T08:00:00Z',
    },
    {
      property: '/properties/confidence',
      dataset: 'Overture',
      license: 'CDLA-Permissive-2.0',
      update_time: '2026-01-15T00:00:00.000Z',
    },
  ],
  taxonomy: { primary: 'software_development' },
  ...at(32.85, 39.92),
  ...change,
});

export const at = (lon: number, lat: number) => ({
  bbox: { xmin: lon, xmax: lon, ymin: lat, ymax: lat },
});

// An IT company in the province next to Ankara. Every real release has both categories, so
// an import needs one of each.
export const elsewhere = (change: Partial<Place> = {}): Place =>
  place({
    ...at(33.61, 40.6),
    addresses: [{ freeform: null, locality: 'Çankırı', region: null }],
    taxonomy: { primary: 'information_technology_company' },
    ...change,
  });

type Fields = SchemaElement[];
const text = (name: string): Fields => [
  {
    name,
    type: 'BYTE_ARRAY',
    converted_type: 'UTF8',
    repetition_type: 'OPTIONAL',
  },
];
const number = (name: string, type: 'FLOAT' | 'DOUBLE'): Fields => [
  { name, type, repetition_type: 'OPTIONAL' },
];
const struct = (name: string, ...fields: Fields[]): Fields => [
  { name, num_children: fields.length, repetition_type: 'OPTIONAL' },
  ...fields.flat(),
];
const listOf = (name: string, element: Fields): Fields => [
  {
    name,
    num_children: 1,
    converted_type: 'LIST',
    repetition_type: 'OPTIONAL',
  },
  { name: 'list', num_children: 1, repetition_type: 'REPEATED' },
  ...element,
];

// The part of Overture's columns that the import or a test looks at.
const COLUMNS: Record<keyof Place, Fields> = {
  id: text('id'),
  confidence: number('confidence', 'DOUBLE'),
  websites: listOf('websites', text('element')),
  emails: listOf('emails', text('element')),
  phones: listOf('phones', text('element')),
  addresses: listOf(
    'addresses',
    struct('element', text('freeform'), text('locality'), text('region')),
  ),
  names: struct('names', text('primary')),
  sources: listOf(
    'sources',
    struct(
      'element',
      text('property'),
      text('dataset'),
      text('license'),
      text('update_time'),
    ),
  ),
  taxonomy: struct('taxonomy', text('primary')),
  bbox: struct(
    'bbox',
    number('xmin', 'FLOAT'),
    number('xmax', 'FLOAT'),
    number('ymin', 'FLOAT'),
    number('ymax', 'FLOAT'),
  ),
};

function parquetFile(
  places: Place[],
  rowGroupSize: number,
  newNames: Record<string, string>,
): ArrayBuffer {
  const names = Object.keys(COLUMNS) as (keyof Place)[];
  const rename = (name: string) => newNames[name] ?? name;
  return parquetWriteBuffer({
    schema: [
      { name: 'schema', num_children: names.length },
      ...names.flatMap((name) => COLUMNS[name]),
    ].map((field) => ({ ...field, name: rename(field.name) })),
    columnData: names.map((name) => ({
      name: rename(name),
      data: places.map((one) => one[name]),
    })),
    rowGroupSize,
    codec: 'ZSTD',
    compressors: { ZSTD: (bytes) => new Uint8Array(zstdCompressSync(bytes)) },
  });
}

// All places are in the file that covers Turkey. New names for its fields make it a file
// whose format has changed.
export function syntheticOverture(
  places: Place[],
  rowGroupSize = 100,
  newNames: Record<string, string> = {},
) {
  const file = parquetFile(places, rowGroupSize, newNames);
  const item = (number: string, bbox: number[]) => ({
    bbox,
    assets: {
      aws: {
        href: `${FILES}/part-${number}.zstd.parquet`,
        'file:size': file.byteLength,
      },
    },
  });
  const documents: Record<string, unknown> = {
    '/catalog.json': { latest: RELEASE, links: [] },
    [`/${RELEASE}/places/place/collection.json`]: {
      links: [
        { rel: 'root', href: `${CATALOGUE}/catalog.json` },
        ...['00000', '00001', '00002'].map((number) => ({
          rel: 'item',
          href: `${CATALOGUE}/${RELEASE}/places/place/${number}/${number}.json`,
        })),
      ],
    },
    [`/${RELEASE}/places/place/00000/00000.json`]: item('00000', AMERICA),
    [`/${RELEASE}/places/place/00001/00001.json`]: item('00001', AFRICA),
    [`/${RELEASE}/places/place/00002/00002.json`]: item('00002', TURKEY),
  };

  const urls: string[] = [];
  // The parts of the file that were asked for, end exclusive.
  const ranges: [number, number][] = [];
  const send: typeof fetch = async (...request) => {
    const { url, headers, signal } = new Request(...request);
    signal.throwIfAborted();
    urls.push(url);
    const document = documents[url.replace(CATALOGUE, '')];
    if (document) return Response.json(document);
    const range = headers.get('range');
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
    if (url !== `${FILES}/part-00002.zstd.parquet` || !last) {
      throw new Error(`Unexpected request for ${url} (${range})`);
    }
    ranges.push([Number(first), Number(last) + 1]);
    return new Response(file.slice(Number(first), Number(last) + 1), {
      status: 206,
    });
  };

  return {
    send,
    urls,
    ranges,
    documents,
    size: file.byteLength,
    // Where the file has the values of each column, end exclusive.
    chunks: parquetMetadata(file).row_groups.flatMap(({ columns }, rowGroup) =>
      columns.map(({ meta_data }) => {
        const chunk = meta_data!;
        const start = Number(
          chunk.dictionary_page_offset ?? chunk.data_page_offset,
        );
        return {
          rowGroup,
          column: chunk.path_in_schema[0],
          start,
          end: start + Number(chunk.total_compressed_size),
        };
      }),
    ),
  };
}
