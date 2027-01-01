import { findPossibleDuplicates } from './possible-duplicates.js';

const find = (...websites: (string | null)[]) => {
  const companies = websites.map((website, i) => ({
    id: `${i}`,
    name: `Örnek ${i}`,
    website,
  }));
  const found = findPossibleDuplicates(companies);
  return companies.map(({ id }) => found.get(id) ?? []);
};

describe('findPossibleDuplicates', () => {
  it.each([
    ['the same address', 'https://ornek.example/'],
    ['another page', 'https://ornek.example/iletisim?dil=tr'],
    ['www', 'https://www.ornek.example/'],
    ['http', 'http://ornek.example'],
    ['capital letters', 'https://ORNEK.example/'],
  ])('recognizes a website by %s', (_, website) => {
    expect(find('https://ornek.example/', website)).toEqual([
      ['Örnek 1'],
      ['Örnek 0'],
    ]);
  });

  it('names all the others', () => {
    const website = 'https://ornek.example/';

    expect(find(website, website, website)).toEqual([
      ['Örnek 1', 'Örnek 2'],
      ['Örnek 0', 'Örnek 2'],
      ['Örnek 0', 'Örnek 1'],
    ]);
  });

  it.each([
    ['other websites', 'https://ornek.example/', 'https://ornek2.example/'],
    ['a part of the website', 'https://a.example/', 'https://b.a.example/'],
    ['no website', null, null],
    ['something that is no address', 'yok', 'yok'],
  ])('finds nothing in common in %s', (_, first, second) => {
    expect(find(first, second)).toEqual([[], []]);
  });
});
