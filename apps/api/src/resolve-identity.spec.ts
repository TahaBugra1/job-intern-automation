import { resolveIdentity } from './resolve-identity.js';

const NAME = 'Örnek Yazılım';
const SCHEME = 'ornek-sicil';

// Records as the source gives them.
const incoming = (value: string, scheme = SCHEME) => ({
  name: NAME,
  identifier: { scheme, value },
});
const incomingWithout = { name: NAME, identifier: null };

// The identity columns of Company and SourceRecord.
const stored = (value: string) => ({
  identifierScheme: SCHEME,
  identifierValue: value,
});
const storedWithout = { identifierScheme: null, identifierValue: null };

describe('resolveIdentity', () => {
  describe('of a new record', () => {
    const companies = [
      { id: 'company-0', name: NAME, ...storedWithout },
      { id: 'company-1', name: NAME, ...stored('1001') },
      { id: 'company-2', name: NAME, ...stored('AB-1') },
    ];

    it('finds the company with the same identity', () => {
      expect(resolveIdentity(incoming('1001'), null, companies)).toMatchObject({
        companyId: 'company-1',
        conflict: false,
      });
    });

    it.each([
      ['a different identity', incoming('2002')],
      ['the same value in another scheme', incoming('1001', 'baska-sicil')],
      ['the same value in small letters', incoming('ab-1')],
      ['the same value with spaces around it', incoming(' 1001 ')],
      ['no identity', incomingWithout],
    ])('asks for a new company for a namesake with %s', (_, record) => {
      expect(resolveIdentity(record, null, companies)).toMatchObject({
        companyId: null,
        conflict: false,
      });
    });
  });

  describe('of a known record', () => {
    // Some of the records below come back with the identity of this company.
    const companies = [{ id: 'company-2', ...stored('2002') }];

    it.each([
      ['the same identity', stored('1001'), incoming('1001'), false],
      ['still no identity', storedWithout, incomingWithout, false],
      ['its identity missing', stored('1001'), incomingWithout, false],
      [
        'the identity of another company',
        stored('1001'),
        incoming('2002'),
        true,
      ],
      ['an identity no company has', stored('1001'), incoming('3003'), true],
      [
        'the same value in another scheme',
        stored('1001'),
        incoming('1001', 'baska-sicil'),
        true,
      ],
      ['its value in small letters', stored('AB-1'), incoming('ab-1'), true],
      ['its first identity', storedWithout, incoming('2002'), true],
    ])(
      'keeps its company when it returns with %s',
      (_, before, record, conflict) => {
        const known = { companyId: 'company-1', ...before };

        expect(resolveIdentity(record, known, companies)).toMatchObject({
          companyId: 'company-1',
          conflict,
        });
      },
    );
  });

  // The third one is a tab and a non-breaking space.
  describe.each([
    { scheme: SCHEME, value: '' },
    { scheme: SCHEME, value: '  ' },
    { scheme: SCHEME, value: '\t\u00a0' },
    { scheme: '', value: '1001' },
    { scheme: ' ', value: '1001' },
    { scheme: '', value: '' },
  ])('of a record with the blank identity %j', (identifier) => {
    const { scheme, value } = identifier;

    it('never joins a company, not even one stored with the same blanks', () => {
      const companies = [
        { id: 'company-1', identifierScheme: scheme, identifierValue: value },
      ];

      expect(resolveIdentity({ identifier }, null, companies)).toEqual({
        companyId: null,
        conflict: false,
        identifier: null,
      });
    });

    it('treats a known record as if its identity were missing', () => {
      const known = { companyId: 'company-1', ...stored('1001') };

      expect(resolveIdentity({ identifier }, known, [])).toEqual({
        companyId: 'company-1',
        conflict: false,
        identifier: null,
      });
    });
  });

  it('returns a usable identity exactly as the source wrote it', () => {
    const identifier = { scheme: 'Örnek-Sicil', value: ' TR-ı01 ' };

    expect(resolveIdentity({ identifier }, null, []).identifier).toEqual({
      scheme: 'Örnek-Sicil',
      value: ' TR-ı01 ',
    });
  });
});
