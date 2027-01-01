export interface CompanyRecord {
  source: string;
  externalRecordId: string;
  name: string;
  sector: string;
  // Null when the source gives no identity.
  identifier: { scheme: string; value: string } | null;
  offices: { city: string; address: string | null }[];
  url: string;
  checkedAt: string;
  // Campaign conditions refer to these by name. Null means unknown.
  attributes: Record<string, string | number | boolean | null>;
  // Only from a real source: what else it says. None of it has been verified.
  listing?: {
    // Which edition of the source's data.
    release: string;
    // In the words of the source.
    category: string;
    // It may belong to somebody else.
    website: string | null;
    // Who gave the record to the source, and under which licence.
    provider: string;
    license: string | null;
    // A date without a time, such as 2026-12-07.
    updatedOn: string | null;
  };
}

// Invented companies; .example links never lead to a real site.
const SAMPLE_RECORDS: readonly CompanyRecord[] = [
  {
    source: 'kaynak-a',
    externalRecordId: 'a-1',
    name: 'Örnek Yazılım A.Ş.',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '1001' },
    offices: [{ city: 'İstanbul', address: 'Örnek Cad. 1' }],
    url: 'https://kaynak-a.example/sirket/a-1',
    checkedAt: '2026-12-01T09:00:00Z',
    attributes: { engineerCount: 40, hasJobPosting: true },
  },
  // The same company as a-1, spelled differently by another source.
  {
    source: 'kaynak-b',
    externalRecordId: 'b-1',
    name: 'ÖRNEK YAZILIM ANONİM ŞİRKETİ',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '1001' },
    offices: [{ city: 'Ankara', address: 'Örnek Sok. 2' }],
    url: 'https://kaynak-b.example/firma/b-1',
    checkedAt: '2026-12-02T09:00:00Z',
    attributes: { engineerCount: 40, hasJobPosting: true },
  },
  // A namesake of a-1, but another company.
  {
    source: 'kaynak-a',
    externalRecordId: 'a-2',
    name: 'Örnek Yazılım Ltd. Şti.',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '2002' },
    offices: [{ city: 'İstanbul', address: 'Deneme Cad. 3' }],
    url: 'https://kaynak-a.example/sirket/a-2',
    checkedAt: '2026-12-01T09:05:00Z',
    attributes: { engineerCount: 12, hasJobPosting: true },
  },
  // No identity.
  {
    source: 'kaynak-b',
    externalRecordId: 'b-2',
    name: 'Örnek Bulut',
    sector: 'Yazılım',
    identifier: null,
    offices: [{ city: 'Ankara', address: 'Deneme Sok. 4' }],
    url: 'https://kaynak-b.example/firma/b-2',
    checkedAt: '2026-12-02T09:05:00Z',
    attributes: { engineerCount: 15, hasJobPosting: true },
  },
  // No job posting.
  {
    source: 'kaynak-a',
    externalRecordId: 'a-3',
    name: 'Örnek Mobil',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '3003' },
    offices: [{ city: 'İstanbul', address: 'Örnek Cad. 5' }],
    url: 'https://kaynak-a.example/sirket/a-3',
    checkedAt: '2026-12-01T09:10:00Z',
    attributes: { engineerCount: 25, hasJobPosting: false },
  },
  // Unknown engineer count.
  {
    source: 'kaynak-a',
    externalRecordId: 'a-4',
    name: 'Örnek Veri',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '4004' },
    offices: [{ city: 'Ankara', address: 'Örnek Sok. 6' }],
    url: 'https://kaynak-a.example/sirket/a-4',
    checkedAt: '2026-12-01T09:15:00Z',
    attributes: { engineerCount: null, hasJobPosting: true },
  },
  // Another city than the example campaign's İstanbul and Ankara.
  {
    source: 'kaynak-b',
    externalRecordId: 'b-3',
    name: 'Örnek Oyun',
    sector: 'Yazılım',
    identifier: { scheme: 'ornek-sicil', value: '5005' },
    offices: [{ city: 'İzmir', address: 'Örnek Cad. 7' }],
    url: 'https://kaynak-b.example/firma/b-3',
    checkedAt: '2026-12-02T09:10:00Z',
    attributes: { engineerCount: 30, hasJobPosting: true },
  },
  // Another sector.
  {
    source: 'kaynak-b',
    externalRecordId: 'b-4',
    name: 'Örnek Lojistik',
    sector: 'Lojistik',
    identifier: { scheme: 'ornek-sicil', value: '6006' },
    offices: [{ city: 'İstanbul', address: 'Örnek Cad. 8' }],
    url: 'https://kaynak-b.example/firma/b-4',
    checkedAt: '2026-12-02T09:15:00Z',
    attributes: { engineerCount: 20, hasJobPosting: true },
  },
];

export class SampleCompanySource {
  constructor(
    private readonly records: readonly CompanyRecord[] = SAMPLE_RECORDS,
  ) {}

  // Asynchronous, as a live source will be.
  async findAll(): Promise<readonly CompanyRecord[]> {
    return this.records;
  }
}
