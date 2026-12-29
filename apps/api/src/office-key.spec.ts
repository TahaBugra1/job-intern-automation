import { officeKey } from './office-key.js';

describe('officeKey', () => {
  // The key is stored in the database, so its exact form matters.
  it('joins the simplified city and address', () => {
    expect(officeKey({ city: 'İstanbul', address: 'Örnek Cad. No:1' })).toBe(
      'istanbul|ornek cad no 1',
    );
  });

  // The last one is spelled with a plain I and a separate dot character.
  it.each(['İstanbul', 'ISTANBUL ', 'istanbul', 'Istanbul', 'I\u0307stanbul'])(
    'gives the city %j the same key as its other spellings',
    (city) => {
      expect(officeKey({ city, address: null })).toBe('istanbul|');
    },
  );

  it.each([
    'Kadıköy Cad. No:1',
    'KADIKOY CAD NO 1',
    '  kadıköy   cad., (no: 1) ',
  ])('gives the address %j the same key as its other spellings', (address) => {
    expect(officeKey({ city: 'İstanbul', address })).toBe(
      'istanbul|kadikoy cad no 1',
    );
  });

  it.each([null, '', ' - '])('treats the address %j as missing', (address) => {
    expect(officeKey({ city: 'Ankara', address })).toBe('ankara|');
  });

  it('keeps different offices apart', () => {
    const keys = [
      { city: 'İstanbul', address: 'Örnek Cad. 1' },
      { city: 'Ankara', address: 'Örnek Cad. 1' },
      { city: 'İstanbul', address: 'Örnek Cad. 2' },
      { city: 'İstanbul', address: null },
      { city: 'İstanbul Örnek', address: 'Cad. 1' },
      // Letters of other alphabets, and the marks that tell them apart.
      { city: '東京', address: null },
      { city: '大阪', address: null },
      { city: 'かが', address: null },
      { city: 'かか', address: null },
    ].map(officeKey);

    expect(new Set(keys).size).toBe(keys.length);
  });
});
