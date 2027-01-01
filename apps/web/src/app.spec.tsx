import { act, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { Campaign, CompanyResult } from './api';
import { App } from './app';

const internship: Campaign = {
  id: 'internship',
  name: 'Staj',
  cities: ['İstanbul', 'Ankara'],
  sectors: ['Yazılım'],
  conditions: [
    { key: 'engineerCount', operator: 'gte', value: 10, required: true },
  ],
  resultLimit: 25,
  source: 'sample',
};
const fullTime: Campaign = {
  id: 'full-time',
  name: 'Tam zamanlı',
  cities: ['İzmir'],
  sectors: ['Lojistik'],
  conditions: [],
  resultLimit: 5,
  source: 'sample',
};

const company = (
  name: string,
  change: Partial<CompanyResult> = {},
): CompanyResult => ({
  company: { id: `id-${name}`, name, sector: 'Yazılım' },
  offices: [{ city: 'İstanbul', address: null }],
  sources: [
    {
      source: 'kaynak-a',
      url: 'https://kaynak-a.example/sirket/1',
      checkedAt: '2026-12-01T09:00:00.000Z',
    },
  ],
  matchReasons: [
    { type: 'city', value: 'İstanbul' },
    { type: 'sector', value: 'Yazılım' },
  ],
  unknownConditions: [],
  verificationRequired: false,
  identityKnown: true,
  identityConflict: false,
  possibleDuplicates: [],
  ...change,
});
const [a, b, c] = ['A', 'B', 'C'].map((name) => company(name));

// What the stand-in for the API stores, by campaign.
let campaigns: Campaign[];
let results: Record<string, CompanyResult[]>;
let shortlists: Record<string, string[]>;
// What the next search finds.
let found: CompanyResult[];
// Replaces single answers, such as { 'GET /api/campaigns': () => ... }.
let answers: Record<string, () => unknown>;
let sent: { request: string; body: unknown }[];

const list = (companies: CompanyResult[]) => ({
  total: companies.length,
  results: companies,
});
const failure = (status: number, message: string | string[]) =>
  Response.json({ statusCode: status, message }, { status });
const unreachable = () => {
  throw new TypeError('Failed to fetch');
};

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const { method = 'GET' } = init;
  const request = `${method} ${path}`;
  const body = init.body ? JSON.parse(init.body as string) : undefined;
  sent.push({ request, body });
  if (answers[request]) {
    const answer = await answers[request]();
    return answer instanceof Response ? answer : Response.json(answer);
  }
  const type = new Headers(init.headers).get('content-type');
  if (method === 'POST' && type !== 'application/json') {
    return failure(415, 'Send application/json');
  }
  // Such as /api/campaigns/real/shortlist/id-A/assessment.
  const [, , , id, part = 'campaigns', companyId, resource = part] =
    path.split('/');
  switch (`${method} ${resource}`) {
    case 'GET campaigns':
      return Response.json(campaigns);
    case 'POST campaigns': {
      const campaign = { ...body, id: 'new' };
      campaigns = [campaign, ...campaigns];
      results.new = [];
      shortlists.new = [];
      return Response.json(campaign, { status: 201 });
    }
    case 'POST searches': {
      const added = found.filter((result) => !results[id].includes(result));
      results[id] = [...results[id], ...added];
      return Response.json({
        matchedTotal: found.length,
        alreadyPresent: found.length - added.length,
        added: added.length,
        limit: 25,
        limitReached: false,
        conflicts: [],
        source: 'sample',
      });
    }
    case 'GET results':
      return Response.json(list(results[id]));
    case 'PUT shortlist':
      shortlists[id] = body.companyIds;
    // falls through
    case 'GET shortlist':
      return Response.json(
        list(
          results[id].filter(({ company }) =>
            shortlists[id].includes(company.id),
          ),
        ),
      );
    case 'PUT assessment': {
      // Another time for each review.
      const reviewedAt = `2027-01-02T12:00:0${sent.length % 10}.000Z`;
      results[id] = results[id].map((result) =>
        result.company.id === companyId
          ? { ...result, assessment: { ...body, reviewedAt } }
          : result,
      );
      return Response.json({});
    }
    default:
      return failure(404, `Cannot ${request}`);
  }
}

beforeEach(() => {
  campaigns = [internship, fullTime];
  results = { internship: [a, b, c], 'full-time': [] };
  shortlists = { internship: [], 'full-time': [] };
  found = [];
  answers = {};
  sent = [];
  localStorage.clear();
  vi.stubGlobal('fetch', api);
});
afterEach(() => vi.unstubAllGlobals());

const open = () => {
  const { unmount } = render(<App />);
  return { user: userEvent.setup({ delay: null }), close: unmount };
};
// Lets answers arrive that nothing on the page waits for.
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));

const button = (name: string | RegExp) =>
  screen.findByRole<HTMLButtonElement>('button', { name });
const checkbox = (name: string) =>
  screen.findByRole<HTMLInputElement>('checkbox', { name });
const card = (name: string) => screen.findByRole('article', { name });
const pick = () =>
  screen.findByRole<HTMLSelectElement>('combobox', { name: 'Kampanya' });
const alertText = async () => (await screen.findByRole('alert')).textContent;
const bodiesOf = (request: string) =>
  sent.filter((one) => one.request === request).map(({ body }) => body);

const valid = {
  'Kampanya adı': 'Yaz stajı',
  'Şehirler (virgülle ayır)': ' İstanbul,Ankara , ',
  'Sektörler (virgülle ayır)': 'Yazılım',
};
const fill = async (user: UserEvent, fields: Record<string, string>) => {
  for (const [label, value] of Object.entries(fields)) {
    const field = await screen.findByLabelText(label);
    await user.clear(field);
    if (value) await user.type(field, value);
  }
};

it('always says that the data is a sample', async () => {
  answers['GET /api/campaigns'] = unreachable;
  open();

  screen.getByText(/Örnek veri, canlı kaynak değil/);
  await screen.findByRole('alert');
  screen.getByText(/Örnek veri, canlı kaynak değil/);
});

describe('campaigns', () => {
  it('are loaded first, then the newest one is open', async () => {
    const answer = Promise.withResolvers<Campaign[]>();
    answers['GET /api/campaigns'] = () => answer.promise;
    open();
    screen.getByText('Kampanyalar yükleniyor…');

    answer.resolve(campaigns);

    await screen.findByRole('heading', { name: 'Staj' });
    screen.getByText(
      /^İstanbul, Ankara · Yazılım · Mühendis sayısı: en az 10 \(zorunlu\)/,
    );
    expect(screen.queryByText('Kampanyalar yükleniyor…')).toBeNull();
    expect((await pick()).selectedOptions[0].text).toContain('Staj');
  });

  it.each([
    ['the API cannot be reached', unreachable, 'API yanıt vermiyor'],
    [
      'only the development proxy answers',
      () => new Response(null, { status: 502 }),
      'API yanıt vermiyor',
    ],
    [
      'the API reports an error',
      () => failure(500, 'Internal server error'),
      'Internal server error (500)',
    ],
  ])('can be loaded again when %s', async (_, answer, reason) => {
    answers['GET /api/campaigns'] = answer;
    const { user } = open();
    expect(await alertText()).toContain('Kampanyalar yüklenemedi.');
    expect(await alertText()).toContain(reason);

    answers = {};
    await user.click(await button('Yeniden dene'));

    await screen.findByRole('heading', { name: 'Staj' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('can be chosen, and a reopened page remembers the choice', async () => {
    const { user, close } = open();
    await user.selectOptions(await pick(), 'full-time');
    await screen.findByRole('heading', { name: 'Tam zamanlı' });

    close();
    const reopened = open();
    await screen.findByRole('heading', { name: 'Tam zamanlı' });

    // Gone, for example after the database was set up again.
    reopened.close();
    campaigns = [internship];
    open();
    await screen.findByRole('heading', { name: 'Staj' });
  });

  it('show the same one in a reopened page, even if a newer one exists by then', async () => {
    const { close } = open();
    await screen.findByRole('heading', { name: 'Staj' });

    close();
    campaigns = [{ ...fullTime, id: 'newer', name: 'Daha yeni' }, ...campaigns];
    open();

    await screen.findByRole('heading', { name: 'Staj' });
  });

  it('never show an answer that belongs to another one', async () => {
    const late = Promise.withResolvers<unknown>();
    answers['GET /api/campaigns/internship/results'] = () => late.promise;
    results['full-time'] = [company('Lojistik')];
    const { user } = open();

    await user.selectOptions(await pick(), 'full-time');
    await card('Lojistik');
    late.resolve(list([a]));
    await settle();

    expect(screen.getAllByRole('article')).toHaveLength(1);
    await card('Lojistik');
  });
});

describe('a new campaign', () => {
  beforeEach(() => {
    campaigns = [];
  });

  it('is sent as typed and then open', async () => {
    const { user } = open();
    await fill(user, valid);
    await user.click(await button('Kampanyayı oluştur'));

    await screen.findByRole('heading', { name: 'Yaz stajı' });
    expect(bodiesOf('POST /api/campaigns')).toEqual([
      {
        name: 'Yaz stajı',
        cities: ['İstanbul', 'Ankara'],
        sectors: ['Yazılım'],
        conditions: [],
        resultLimit: 25,
        source: 'sample',
      },
    ]);
    // The form is empty again, ready for another campaign.
    expect(screen.getByLabelText<HTMLInputElement>('Kampanya adı').value).toBe(
      '',
    );
  });

  it('is open even if another campaign was chosen before, also in a reopened page', async () => {
    campaigns = [internship, fullTime];
    const { user, close } = open();
    await user.selectOptions(await pick(), 'full-time');
    await user.click(screen.getByText('Yeni kampanya'));
    await fill(user, valid);
    await user.click(await button('Kampanyayı oluştur'));

    await screen.findByRole('heading', { name: 'Yaz stajı' });
    expect(screen.queryByRole('heading', { name: 'Tam zamanlı' })).toBeNull();

    close();
    open();
    await screen.findByRole('heading', { name: 'Yaz stajı' });
  });

  it('has the conditions that were filled in', async () => {
    const { user } = open();
    await fill(user, {
      ...valid,
      'En az mühendis sayısı': '10',
      'Bir aramada en fazla yeni şirket': '5',
    });
    await user.selectOptions(screen.getByLabelText('Açık iş ilanı'), 'Var');
    const [engineers] = screen.getAllByRole('checkbox', { name: /zorunlu/i });
    await user.click(engineers);
    await user.click(await button('Kampanyayı oluştur'));

    await screen.findByRole('heading', { name: 'Yaz stajı' });
    expect(bodiesOf('POST /api/campaigns')).toMatchObject([
      {
        conditions: [
          { key: 'engineerCount', operator: 'gte', value: 10, required: true },
          {
            key: 'hasJobPosting',
            operator: 'eq',
            value: true,
            required: false,
          },
        ],
        resultLimit: 5,
      },
    ]);
  });

  it.each([
    ['a blank name', { 'Kampanya adı': '  ' }],
    ['no city', { 'Şehirler (virgülle ayır)': '' }],
    ['only a comma as cities', { 'Şehirler (virgülle ayır)': ' , ' }],
    ['only a comma as sectors', { 'Sektörler (virgülle ayır)': ',' }],
    ['a limit of 0', { 'Bir aramada en fazla yeni şirket': '0' }],
    ['a limit of 101', { 'Bir aramada en fazla yeni şirket': '101' }],
    ['half a company as limit', { 'Bir aramada en fazla yeni şirket': '2.5' }],
    ['no limit', { 'Bir aramada en fazla yeni şirket': '' }],
  ])('is not sent with %s', async (_, change) => {
    const { user } = open();
    await fill(user, { ...valid, ...change });
    await user.click(await button('Kampanyayı oluştur'));
    await settle();

    expect(bodiesOf('POST /api/campaigns')).toEqual([]);
  });

  it('can be sent again after a failure without typing it again', async () => {
    const answer = Promise.withResolvers<unknown>();
    answers['POST /api/campaigns'] = () => answer.promise;
    const { user } = open();
    await fill(user, valid);
    await user.click(await button('Kampanyayı oluştur'));
    expect((await button('Oluşturuluyor…')).disabled).toBe(true);

    answer.resolve(failure(400, ['name: Too small', 'cities: Too small']));
    const text = await alertText();
    expect(text).toContain('Kampanya oluşturulamadı.');
    expect(text).toContain('name: Too small, cities: Too small (400)');

    answers = {};
    await user.click(await button('Kampanyayı oluştur'));
    await screen.findByRole('heading', { name: 'Yaz stajı' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a search', () => {
  const search = 'Örnek şirketlerde ara';

  beforeEach(() => {
    results.internship = [];
  });

  it('shows what it has found and how many results there are', async () => {
    found = [a, b];
    const { user } = open();
    await screen.findByText('0 sonuç');

    await user.click(await button(search));
    await screen.findByText('2 sonuç');
    screen.getByText(/2 uygun şirket bulundu, 2 yeni sonuç eklendi/);
    await card('A');
    await card('B');

    found = [a, b, c];
    await user.click(await button(search));
    await screen.findByText('3 sonuç');
    screen.getByText(/3 uygun şirket bulundu, 1 yeni sonuç eklendi/);
  });

  it('tells when the limit has left companies out', async () => {
    const { user } = open();
    const answer = { matchedTotal: 9, alreadyPresent: 0, added: 5, limit: 5 };
    answers['POST /api/campaigns/internship/searches'] = () => ({
      ...answer,
      limitReached: false,
    });
    await user.click(await button(search));
    await screen.findByText(/9 uygun şirket bulundu, 5 yeni sonuç eklendi/);
    expect(screen.queryByText(/yeniden ara/)).toBeNull();

    answers['POST /api/campaigns/internship/searches'] = () => ({
      ...answer,
      limitReached: true,
    });
    await user.click(await button(search));
    await screen.findByText(/en fazla 5 yeni şirket.*yeniden ara/i);
  });

  it('shows that it is running and cannot be started twice', async () => {
    const answer = Promise.withResolvers<unknown>();
    answers['POST /api/campaigns/internship/searches'] = () => answer.promise;
    const { user } = open();
    await screen.findByText('0 sonuç');

    await user.click(await button(search));
    expect((await button('Aranıyor…')).disabled).toBe(true);

    answer.resolve({ matchedTotal: 0, added: 0, limit: 25 });
    expect((await button(search)).disabled).toBe(false);
  });

  it('keeps the earlier results when it fails', async () => {
    found = [a];
    const { user } = open();
    await user.click(await button(search));
    await card('A');
    screen.getByText(/uygun şirket bulundu/);

    answers['POST /api/campaigns/internship/searches'] = () =>
      failure(502, 'The company source failed');
    await user.click(await button(search));

    const text = await alertText();
    expect(text).toContain('Arama tamamlanamadı.');
    expect(text).toContain('The company source failed (502)');
    expect(screen.queryByText(/uygun şirket bulundu/)).toBeNull();
    await card('A');
  });
});

describe('results', () => {
  const engineers = internship.conditions[0];
  const jobPosting = {
    key: 'hasJobPosting',
    operator: 'eq' as const,
    value: true,
    required: false,
  };

  it('show where a company was found and why it fits', async () => {
    results.internship = [
      company('A', {
        offices: [
          { city: 'Ankara', address: 'Örnek Sok. 2' },
          { city: 'İstanbul', address: null },
        ],
        sources: [
          {
            source: 'kaynak-a',
            url: 'https://kaynak-a.example/sirket/a-1',
            checkedAt: '2026-12-01T09:00:00.000Z',
          },
          {
            source: 'kaynak-b',
            url: 'https://kaynak-b.example/firma/b-1',
            checkedAt: '2026-12-02T09:00:00.000Z',
          },
        ],
        matchReasons: [
          { type: 'city', value: 'Ankara' },
          { type: 'sector', value: 'Yazılım' },
          { type: 'condition', condition: engineers, value: 40 },
          { type: 'condition', condition: jobPosting, value: true },
        ],
      }),
    ];
    open();
    const shown = within(await card('A'));

    for (const text of [
      'Ankara, Örnek Sok. 2',
      'İstanbul',
      'Şehir: Ankara',
      'Sektör: Yazılım',
      'Mühendis sayısı: 40 (en az 10)',
      'Açık iş ilanı: var',
      /01\.12\.2026/,
      /02\.12\.2026/,
    ]) {
      shown.getByText(text);
    }
    expect(
      shown.getAllByRole<HTMLAnchorElement>('link').map(({ href }) => href),
    ).toEqual([
      'https://kaynak-a.example/sirket/a-1',
      'https://kaynak-b.example/firma/b-1',
    ]);
    expect(shown.queryByText('Doğrulama gerekli')).toBeNull();
  });

  it.each<[string, Partial<CompanyResult>, RegExp]>([
    ['no source gives an identity', { identityKnown: false }, /kimliği yok/],
    ['identities differ', { identityConflict: true }, /farklı bir kimlik/],
    [
      'a required value is unknown',
      { unknownConditions: [{ condition: engineers, values: [] }] },
      /Mühendis sayısı: bilinmiyor.*en az 10/,
    ],
    [
      'sources disagree about a required value',
      { unknownConditions: [{ condition: engineers, values: [40, 0] }] },
      /Mühendis sayısı: .*40, 0.*en az 10/,
    ],
  ])('ask for verification when %s', async (_, change, reason) => {
    results.internship = [
      company('A', { ...change, verificationRequired: true }),
      b,
    ];
    open();

    const warning = within(await card('A')).getByText('Doğrulama gerekli');
    within(warning.parentElement!).getByText(reason);
    expect(within(await card('B')).queryByText('Doğrulama gerekli')).toBeNull();
  });

  it('name an unknown optional value without asking for verification', async () => {
    const unknownConditions = [{ condition: jobPosting, values: [] }];
    results.internship = [company('A', { unknownConditions })];
    open();

    const shown = within(await card('A'));
    shown.getByText(/Açık iş ilanı: bilinmiyor/);
    expect(shown.queryByText('Doğrulama gerekli')).toBeNull();
  });

  it('link to web addresses only', async () => {
    const [source] = a.sources;
    results.internship = [
      company('A', {
        sources: [
          { ...source, source: 'app', url: 'some-app://open' },
          { ...source, source: 'script', url: 'javascript:alert(1)' },
          { ...source, source: 'web', url: 'HTTP://web.example/' },
        ],
      }),
    ];
    open();

    const shown = within(await card('A'));
    shown.getByText(/app/);
    shown.getByText(/script/);
    expect(
      shown.getAllByRole('link').map(({ textContent }) => textContent),
    ).toEqual(['web']);
  });

  it.each(['results', 'shortlist'])(
    'can be loaded again when the %s are missing, and nothing can be saved before',
    async (missing) => {
      shortlists.internship = ['id-A'];
      const answer = Promise.withResolvers<unknown>();
      answers[`GET /api/campaigns/internship/${missing}`] = () =>
        answer.promise;
      const { user } = open();
      await screen.findByText('Sonuçlar yükleniyor…');

      answer.resolve(failure(500, 'Internal server error'));
      expect(await alertText()).toContain('Sonuçlar yüklenemedi.');
      expect(screen.queryByRole('button', { name: /kaydet/i })).toBeNull();

      answers = {};
      await user.click(await button('Yeniden dene'));
      expect((await checkbox('A')).checked).toBe(true);
      expect(screen.queryByRole('alert')).toBeNull();
      await button(/kaydet/i);
    },
  );
});

describe('real companies', () => {
  const real: Campaign = {
    id: 'real',
    name: 'Gerçek',
    cities: ['Ankara'],
    sectors: ['Yazılım'],
    conditions: [],
    resultLimit: 25,
    source: 'overture',
  };
  type Listing = NonNullable<CompanyResult['sources'][number]['listing']>;
  const candidate = (
    name: string,
    { category = 'software_development', ...listing }: Partial<Listing> = {},
    change: Partial<CompanyResult> = {},
  ) =>
    company(name, {
      offices: [{ city: 'Ankara', address: 'Örnek Cad. 1' }],
      sources: [
        {
          source: 'overture',
          url: 'https://kayit.example/1',
          checkedAt: '2026-12-31T09:00:00.000Z',
          listing: {
            recordId: 'kayit-1',
            release: '2026-12-16.0',
            category,
            website: 'https://www.ornek.example/',
            provider: 'meta',
            license: 'CDLA-Permissive-2.0',
            updatedOn: '2026-12-07',
            ...listing,
          },
        },
      ],
      matchReasons: [
        { type: 'city', value: 'Ankara' },
        { type: 'sector', value: 'Yazılım', category },
      ],
      verificationRequired: true,
      identityKnown: false,
      ...change,
    });
  const links = (inside: HTMLElement) =>
    within(inside)
      .queryAllByRole<HTMLAnchorElement>('link')
      .map(({ href }) => href);

  beforeEach(() => {
    campaigns = [real, internship];
    results.real = [candidate('A')];
    shortlists.real = [];
  });

  it('never stand under the notice for the sample, nor the sample under theirs', async () => {
    const { user } = open();
    await card('A');
    screen.getByText(/Gerçek kayıtlar, doğrulanmış bilgi değil/);
    expect(screen.queryByText(/Örnek veri, canlı kaynak değil/)).toBeNull();
    expect(screen.queryByText(/Örnek şirketlerde ara/)).toBeNull();

    await user.selectOptions(await pick(), 'internship');
    await card('B');
    screen.getByText(/Örnek veri, canlı kaynak değil/);
    expect(screen.queryByText(/Gerçek kayıtlar/)).toBeNull();
  });

  it('show what the source says, and that it is not verified', async () => {
    open();
    const shown = await card('A');

    for (const text of [
      'Ankara, Örnek Cad. 1',
      'Doğrulama gerekli',
      'Kaynaklarda şirket kimliği yok.',
      'Sektör doğrulanmadı, yalnız Overture’ın kategorisine dayanıyor.',
      'Şehir: Ankara (Overture adresine göre)',
      'Sektör: Yazılım olabilir (Overture kategorisi: software_development)',
      'Doğrulanmamış site adayı',
      'Overture Places',
      /31\.12\.2026/,
      'Sürüm: 2026-12-16.0',
      'Veriyi sağlayan: meta',
      'Lisans: CDLA-Permissive-2.0',
      'Sağlayana göre güncelleme: 07.12.2026',
      'Kayıt kimliği: kayit-1 (şirket sicil numarası değil)',
    ]) {
      within(shown).getByText(text);
    }
    expect(links(shown)).toEqual([
      'https://www.ornek.example/',
      'https://kayit.example/1',
    ]);
    // Reading the source on that day has verified nothing.
    expect(shown.textContent).toMatch(/içe aktarma: 31\.12\.2026/);
    expect(shown.textContent).not.toMatch(/kontrol|resm[iî]/i);
  });

  it('stand under their category, with the reason why one is the better sign', async () => {
    const category = 'information_technology_company';
    results.real = [
      candidate('A'),
      candidate('B'),
      candidate('C', { category }),
    ];
    const { user } = open();
    await card('C');

    // Both can be seen at the top, without scrolling through all of the first ones.
    const [better, weaker] = [/Yazılım geliştirme/, /Genel bilişim/].map(
      (name) => screen.getByRole<HTMLAnchorElement>('link', { name }),
    );
    expect(better.closest('li')!.textContent).toMatch(/2 aday.*güçlü işaret/);
    expect(weaker.closest('li')!.textContent).toMatch(/1 aday.*zayıf işaret/);

    const [first, second] = [better, weaker].map((link) =>
      document.querySelector<HTMLElement>(link.hash)!,
    );
    const inOrder = [...document.querySelectorAll('h2, article')].filter(
      (one) => one === first || one === second || one.matches('article'),
    );
    expect(inOrder).toEqual([
      first,
      await card('A'),
      await card('B'),
      second,
      await card('C'),
    ]);

    // The sample has no categories.
    await user.selectOptions(await pick(), 'internship');
    await card('B');
    expect(screen.queryByRole('link', { name: /aday$/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: '' })).toBeNull();
  });

  it('say what the source leaves open', async () => {
    results.real = [
      candidate(
        'A',
        { website: null, license: null, updatedOn: null },
        { offices: [{ city: 'Ankara', address: null }] },
      ),
    ];
    open();
    const shown = within(await card('A'));

    const website = shown.getByText('Doğrulanmamış site adayı').parentElement!;
    within(website).getByText('bilinmiyor');
    for (const text of [
      'Ankara, adres bilinmiyor',
      'Mühendis sayısı: bilinmiyor',
      'Açık iş ilanı: bilinmiyor',
      'Lisans: bilinmiyor',
      'Sağlayana göre güncelleme: bilinmiyor',
    ]) {
      shown.getByText(text);
    }
  });

  it('say only once that the value of a condition is unknown', async () => {
    const [condition] = internship.conditions;
    const unknownConditions = [{ condition, values: [] }];
    results.real = [candidate('A', {}, { unknownConditions })];
    open();
    const shown = within(await card('A'));

    expect(shown.getAllByText(/Mühendis sayısı/)).toHaveLength(1);
    shown.getByText('Mühendis sayısı: bilinmiyor (istenen: en az 10)');
    shown.getByText('Açık iş ilanı: bilinmiyor');
  });

  it('are marked when they may be the same company twice', async () => {
    results.real = [
      candidate('A', {}, { possibleDuplicates: ['A Yazılım', 'A Bilişim'] }),
      candidate('B'),
    ];
    open();

    within(await card('A')).getByText(
      /Olası tekrar.*aynı site adayı.*A Yazılım, A Bilişim/,
    );
    expect(within(await card('B')).queryByText(/Olası tekrar/)).toBeNull();
  });

  it('link to web addresses only', async () => {
    results.real = [candidate('A', { website: 'javascript:alert(1)' })];
    open();

    expect(links(await card('A'))).toEqual(['https://kayit.example/1']);
  });

  it('are called candidates in the outcome of a search', async () => {
    const path = 'POST /api/campaigns/real/searches';
    answers[path] = () => ({ matchedTotal: 948, added: 25, limit: 25 });
    const { user } = open();

    await user.click(await button('Şirket adaylarında ara'));

    await screen.findByText(/948 şirket adayı bulundu, 25 yeni sonuç eklendi/);
  });

  it('come with the attribution that their licences ask for', async () => {
    const { user } = open();
    await card('A');

    const attribution = screen.getByRole('contentinfo');
    for (const text of [
      /Overture Maps Foundation, overturemaps\.org/,
      /Data from Meta/,
      /Data from Microsoft/,
      /Data from Foursquare.*Copyright 2024 Foursquare Labs, Inc\. All rights reserved/,
    ]) {
      expect(attribution.textContent).toMatch(text);
    }
    expect(links(attribution)).toEqual(
      expect.arrayContaining([
        'https://overturemaps.org/',
        'https://cdla.dev/permissive-2-0/',
        'https://www.apache.org/licenses/LICENSE-2.0',
        'https://opensource.foursquare.com/places-notice-txt/',
      ]),
    );

    await user.selectOptions(await pick(), 'internship');
    await card('B');
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  describe('on the shortlist', () => {
    const PUT = 'PUT /api/campaigns/real/shortlist/id-A/assessment';
    const PUT_SHORTLIST = 'PUT /api/campaigns/real/shortlist';
    const suitable = {
      decision: 'suitable',
      evidenceUrl: 'https://www.ornek.example/hakkimizda',
      note: 'Sitede yazılım geliştirdiği yazıyor.',
    } as const;
    const undecided = {
      decision: 'undecided',
      evidenceUrl: null,
      note: null,
    } as const;
    const earlier = { ...suitable, reviewedAt: '2027-01-01T12:00:00.000Z' };
    const ADDRESS = 'Kararın dayandığı sayfanın adresi';
    const NOTE = 'Kısa not';
    const OPTIONAL = ' (isteğe bağlı)';
    const filled = {
      Karar: 'Uygun',
      [ADDRESS]: suitable.evidenceUrl,
      [NOTE]: suitable.note,
    };
    const saveShortlist = /kısa listeyi kaydet/i;

    // All of them work in the card of A, because others can have a form as well.
    const inA = async () => within(await card('A'));
    const field = async (label: string) =>
      (await inA()).getByLabelText<HTMLInputElement>(
        (text) => text.replace(OPTIONAL, '') === label,
      );
    const write = async (user: UserEvent, fields: Record<string, string>) => {
      await user.click((await inA()).getByText(/^(Adayı|Değerlendirmeyi) d/));
      for (const [label, value] of Object.entries(fields)) {
        if (label === 'Karar') {
          await user.selectOptions(await field(label), value);
        } else {
          await user.clear(await field(label));
          if (value) await user.type(await field(label), value);
        }
      }
    };
    const send = async (user: UserEvent) =>
      user.click((await inA()).getByRole('button'));

    const panel = () =>
      screen.findByRole('complementary', { name: 'Kısa liste' });
    // What a card says about the assessment. Undefined when it says nothing.
    const assessmentOf = async (name: string) =>
      within(await card(name)).queryByText('Kullanıcı değerlendirmesi')
        ?.parentElement ?? undefined;

    beforeEach(() => {
      results.real = [candidate('A'), candidate('B')];
      shortlists.real = ['id-A'];
    });

    it('can be assessed by the user, and a reopened page still shows that', async () => {
      const { user, close } = open();
      await write(user, filled);
      await send(user);

      await (await inA()).findByText('Karar: Uygun');
      expect(bodiesOf(PUT)).toEqual([suitable]);
      const form = (await inA()).getByText('Değerlendirmeyi değiştir');
      expect(form.closest('details')!.open).toBe(false);

      const shown = async () => {
        const assessment = (await assessmentOf('A'))!;
        within(assessment).getByText('Karar: Uygun');
        within(assessment).getByText(`Not: ${suitable.note}`);
        expect(links(assessment)).toEqual([suitable.evidenceUrl]);
        expect(assessment.textContent).toMatch(/İnceleme: 02\.01\.2027 \d\d:/);
        expect(await assessmentOf('B')).toBeUndefined();
        within(await panel()).getByText('Kullanıcı değerlendirmesi: Uygun');
      };
      await shown();
      close();
      open();
      await shown();
    });

    it('are still not verified after that', async () => {
      results.real = [candidate('A', {}, { assessment: earlier })];
      open();
      const shown = await card('A');

      for (const text of [
        'Doğrulama gerekli',
        'Sektör doğrulanmadı, yalnız Overture’ın kategorisine dayanıyor.',
        'Sektör: Yazılım olabilir (Overture kategorisi: software_development)',
        'Doğrulanmamış site adayı',
      ]) {
        within(shown).getByText(text);
      }
      expect(shown.textContent).not.toMatch(/resm[iî]|doğrulan(dı|mış)/i);
    });

    it('can be assessed again, starting from the last assessment', async () => {
      results.real = [candidate('A', {}, { assessment: earlier })];
      const { user } = open();
      const change = {
        Karar: 'Uygun değil',
        [NOTE]: 'Yalnız donanım satıyor.',
      };
      expect((await field('Karar')).value).toBe('suitable');
      expect((await field(ADDRESS)).value).toBe(suitable.evidenceUrl);
      expect((await field(NOTE)).value).toBe(suitable.note);

      await write(user, change);
      await send(user);

      await (await inA()).findByText('Karar: Uygun değil');
      expect(bodiesOf(PUT)).toEqual([
        { ...suitable, decision: 'unsuitable', note: change[NOTE] },
      ]);
      expect((await assessmentOf('A'))!.textContent).not.toMatch(/yazılım/);
    });

    it('can stay undecided without a page or a note', async () => {
      const { user } = open();
      await write(user, { Karar: 'Henüz belirsiz' });
      for (const label of [ADDRESS, NOTE]) {
        (await inA()).getByLabelText(label + OPTIONAL);
      }
      await send(user);

      await (await inA()).findByText('Karar: Henüz belirsiz');
      expect(bodiesOf(PUT)).toEqual([undecided]);
      const lines = within((await assessmentOf('A'))!).getAllByRole('listitem');
      expect(lines.map(({ textContent }) => textContent)).toEqual([
        'Karar: Henüz belirsiz',
        'Dayanak: belirtilmedi',
        expect.stringMatching(/^İnceleme: /),
      ]);

      // Opened again, the form still needs no page.
      await write(user, { [NOTE]: 'Sitesi yok.' });
      await send(user);
      await (await inA()).findByText('Not: Sitesi yok.');
      expect(bodiesOf(PUT)[1]).toEqual({ ...undecided, note: 'Sitesi yok.' });
    });

    it('lose the page and the note when the user removes them', async () => {
      results.real = [candidate('A', {}, { assessment: earlier })];
      const { user } = open();
      await write(user, {
        Karar: 'Henüz belirsiz',
        [ADDRESS]: '',
        [NOTE]: ' ',
      });
      await send(user);

      await (await inA()).findByText('Karar: Henüz belirsiz');
      expect(bodiesOf(PUT)).toEqual([undecided]);
    });

    it.each([
      ['Uygun', 'suitable'],
      ['Uygun değil', 'unsuitable'],
    ])(
      'need a page for the decision %s, but no note',
      async (name, decision) => {
        const { user } = open();
        await write(user, { Karar: 'Henüz belirsiz' });
        await user.selectOptions(await field('Karar'), name);
        await send(user);
        await settle();
        expect(bodiesOf(PUT)).toEqual([]);

        const { evidenceUrl } = suitable;
        await user.type((await inA()).getByLabelText(ADDRESS), evidenceUrl);
        await send(user);
        await (await inA()).findByText(`Karar: ${name}`);
        expect(bodiesOf(PUT)).toEqual([{ decision, evidenceUrl, note: null }]);
      },
    );

    it.each([
      ['a decision', { Karar: 'Seç…' }],
      ['a whole address', { [ADDRESS]: 'www.ornek.example' }],
      [
        'a whole address, even undecided',
        { Karar: 'Henüz belirsiz', [ADDRESS]: 'www.ornek.example' },
      ],
    ])('are not assessed without %s', async (_, change) => {
      const { user } = open();
      await write(user, { ...filled, ...change });
      await send(user);
      await settle();

      expect(bodiesOf(PUT)).toEqual([]);
    });

    it('say on their own card why the assessment was not saved, and keep it', async () => {
      shortlists.real = ['id-A', 'id-B'];
      answers[PUT] = () => failure(400, 'note: Too big');
      const { user } = open();
      await write(user, { ...filled, Karar: 'Henüz belirsiz' });
      await send(user);

      const alert = await (await inA()).findByRole('alert');
      expect(alert.textContent).toBe(
        'Değerlendirme kaydedilemedi. Sunucunun yanıtı: note: Too big (400)',
      );
      expect(screen.getAllByRole('alert')).toHaveLength(1);

      answers = {};
      await send(user);
      await (await inA()).findByText('Karar: Henüz belirsiz');
      expect(bodiesOf(PUT)).toEqual(
        Array(2).fill({ ...suitable, decision: 'undecided' }),
      );
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('are the only ones that can be assessed', async () => {
      const assess = 'Adayı değerlendir';
      shortlists.internship = ['id-A'];
      const { user } = open();
      // The companies of the sample are invented.
      await user.selectOptions(await pick(), 'internship');
      await within(await panel()).findByText(/^A/);
      expect(screen.queryByText(assess)).toBeNull();

      await user.selectOptions(await pick(), 'real');
      await (await inA()).findByText(assess);
      // Ticked, but the shortlist is not saved yet.
      await user.click(await checkbox('B'));
      expect(within(await card('B')).queryByText(assess)).toBeNull();
    });

    it('keep the assessment without a place on it, but it cannot be changed then', async () => {
      results.real = [candidate('A', {}, { assessment: earlier })];
      shortlists.real = [];
      open();

      within((await assessmentOf('A'))!).getByText('Karar: Uygun');
      expect(screen.queryByText('Değerlendirmeyi değiştir')).toBeNull();
    });

    it('link to their cards, where their website is', async () => {
      open();
      const link = await within(await panel()).findByRole<HTMLAnchorElement>(
        'link',
        { name: 'A' },
      );

      expect(document.getElementById(link.hash.slice(1))).toBe(await card('A'));
      expect(links(await card('A'))).toContain('https://www.ornek.example/');
    });

    it('cannot be changed while an assessment is being saved', async () => {
      const answer = Promise.withResolvers<unknown>();
      answers[PUT] = () => answer.promise;
      const { user } = open();
      await write(user, filled);
      await send(user);

      for (const name of [
        'Kaydediliyor…',
        'Şirket adaylarında ara',
        saveShortlist,
      ]) {
        expect((await button(name)).disabled).toBe(true);
      }
      for (const label of Object.keys(filled)) {
        expect((await field(label)).disabled).toBe(true);
      }

      answer.resolve({});
      await settle();
      expect((await button('Şirket adaylarında ara')).disabled).toBe(false);
    });

    describe('before an assessment that is not saved is lost', () => {
      const ask = vi.fn<(question?: string) => boolean>();
      const browserAsks = () =>
        !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      const begin = (user: UserEvent) => write(user, { [NOTE]: 'Yarım' });

      beforeEach(() => {
        ask.mockReset();
        vi.stubGlobal('confirm', ask);
      });

      it('ask when another campaign is chosen or the page closes', async () => {
        const { user } = open();
        await write(user, {});
        expect(browserAsks()).toBe(false);
        await user.type(await field(NOTE), 'Yarım');
        expect(browserAsks()).toBe(true);
        // Not next to the button that saves only the list.
        expect(screen.queryByText('Kaydedilmemiş değişiklik var.')).toBeNull();

        ask.mockReturnValue(false);
        await user.selectOptions(await pick(), 'internship');
        expect(ask.mock.calls).toEqual([
          [expect.stringMatching(/kaydedilmemiş değişiklik.*geçmek/)],
        ]);
        expect((await field(NOTE)).value).toBe('Yarım');

        ask.mockReturnValue(true);
        await user.selectOptions(await pick(), 'internship');
        await screen.findByRole('heading', { name: 'Staj' });
        expect(browserAsks()).toBe(false);
      });

      it('do not ask once it is saved', async () => {
        const { user } = open();
        await write(user, filled);
        await send(user);
        await (await inA()).findByText('Karar: Uygun');

        expect(browserAsks()).toBe(false);
        await user.selectOptions(await pick(), 'internship');
        await screen.findByRole('heading', { name: 'Staj' });
        expect(ask).not.toHaveBeenCalled();
      });

      it('ask when the shortlist is saved without that company', async () => {
        const { user } = open();
        await begin(user);
        await user.click(await checkbox('A'));
        ask.mockReturnValue(false);
        await user.click(await button(saveShortlist));
        await settle();

        expect(ask.mock.calls).toEqual([
          [expect.stringMatching(/değerlendirme.*yazdıkların kaybolur/i)],
        ]);
        expect(bodiesOf(PUT_SHORTLIST)).toEqual([]);
        expect((await field(NOTE)).value).toBe('Yarım');

        ask.mockReturnValue(true);
        await user.click(await button(saveShortlist));
        await within(await panel()).findByText('Kayıtlı şirket yok.');
        expect(bodiesOf(PUT_SHORTLIST)).toEqual([{ companyIds: [] }]);
        expect(browserAsks()).toBe(false);
      });

      it('do not ask when the shortlist is saved with that company', async () => {
        const { user } = open();
        await begin(user);
        await user.click(await checkbox('B'));
        await user.click(await button(saveShortlist));
        await within(await panel()).findByText('B');

        expect(ask).not.toHaveBeenCalled();
        expect((await field(NOTE)).value).toBe('Yarım');
        expect(browserAsks()).toBe(true);
      });
    });
  });

  describe('in a new campaign', () => {
    const cities = () =>
      screen.getByLabelText<HTMLInputElement>('Şehirler (virgülle ayır)');
    const sectors = () =>
      screen.getByLabelText<HTMLInputElement>('Sektörler (virgülle ayır)');

    beforeEach(() => {
      campaigns = [];
    });

    it('are called unverified candidates, also before they are chosen', async () => {
      const { user } = open();
      const source = await screen.findByLabelText('Kaynak');
      within(source).getByRole('option', {
        name: 'Overture Places (doğrulanmamış adaylar)',
      });

      await user.selectOptions(source, 'overture');
      screen.getByText(/doğrulanmamış şirket veya yer adaylarıdır/);
      expect(source.closest('form')!.textContent).not.toMatch(/gerçek/i);
    });

    it('can only be asked for in Ankara and Yazılım', async () => {
      const { user } = open();
      await fill(user, { 'Kampanya adı': 'Gerçek' });
      await user.selectOptions(screen.getByLabelText('Kaynak'), 'overture');
      expect(cities().readOnly).toBe(true);
      expect(sectors().readOnly).toBe(true);
      await user.click(await button('Kampanyayı oluştur'));

      await screen.findByText(/Gerçek kayıtlar, doğrulanmış bilgi değil/);
      expect(bodiesOf('POST /api/campaigns')).toEqual([
        {
          name: 'Gerçek',
          cities: ['Ankara'],
          sectors: ['Yazılım'],
          conditions: [],
          resultLimit: 25,
          source: 'overture',
        },
      ]);
      // The next campaign starts with the sample again.
      expect(screen.getByLabelText<HTMLSelectElement>('Kaynak').value).toBe(
        'sample',
      );
    });

    it('can be given up again for the sample with any city', async () => {
      const { user } = open();
      await user.selectOptions(
        await screen.findByLabelText('Kaynak'),
        'overture',
      );
      await user.selectOptions(screen.getByLabelText('Kaynak'), 'sample');
      expect(cities().readOnly).toBe(false);
      await fill(user, valid);
      await user.click(await button('Kampanyayı oluştur'));

      await screen.findByRole('heading', { name: 'Yaz stajı' });
      expect(bodiesOf('POST /api/campaigns')).toMatchObject([
        { cities: ['İstanbul', 'Ankara'], source: 'sample' },
      ]);
    });
  });
});

describe('the shortlist', () => {
  const PUT = 'PUT /api/campaigns/internship/shortlist';
  const panel = () =>
    screen.findByRole('complementary', { name: 'Kısa liste' });
  const saved = async () =>
    within(await panel())
      .queryAllByRole('listitem')
      .map(({ textContent }) => textContent);
  const ticked = async () => {
    await card('A');
    return screen
      .getAllByRole<HTMLInputElement>('checkbox', { name: /^[ABC]$/ })
      .map(({ checked }) => checked);
  };
  const save = /kısa listeyi kaydet/i;

  it('is saved with several companies and is there when the page is reopened', async () => {
    const { user, close } = open();
    expect(await ticked()).toEqual([false, false, false]);
    expect(await saved()).toEqual([]);

    await user.click(await checkbox('A'));
    await user.click(await checkbox('C'));
    expect(await saved()).toEqual([]);
    await user.click(await button(save));

    await within(await panel()).findByText(/^A/);
    expect(bodiesOf(PUT)).toEqual([{ companyIds: ['id-A', 'id-C'] }]);
    expect(await saved()).toEqual([
      expect.stringMatching(/^A/),
      expect.stringMatching(/^C/),
    ]);

    close();
    open();
    expect(await ticked()).toEqual([true, false, true]);
    expect(await saved()).toHaveLength(2);
  });

  it('shows the list that the server returns, not the one that was sent', async () => {
    shortlists.internship = ['id-A'];
    // Another tab has saved in the same moment.
    answers[PUT] = () => list([b, c]);
    const { user } = open();
    await user.click(await checkbox('B'));
    await user.click(await button(save));

    await within(await panel()).findByText(/^C/);
    expect(bodiesOf(PUT)).toEqual([{ companyIds: ['id-A', 'id-B'] }]);
    expect(await saved()).toEqual([
      expect.stringMatching(/^B/),
      expect.stringMatching(/^C/),
    ]);
    expect(await ticked()).toEqual([false, true, true]);
  });

  it('can be cleared', async () => {
    shortlists.internship = ['id-A'];
    const { user } = open();
    await user.click(await checkbox('A'));
    await user.click(await button(save));

    await within(await panel()).findByText('Kayıtlı şirket yok.');
    expect(bodiesOf(PUT)).toEqual([{ companyIds: [] }]);
  });

  it('tells which changes are not saved', async () => {
    shortlists.internship = ['id-A'];
    const { user } = open();
    const unsaved = 'Kaydedilmemiş değişiklik var.';
    await checkbox('B');
    expect(screen.queryByText(unsaved)).toBeNull();

    await user.click(await checkbox('B'));
    screen.getByText(unsaved);
    // The same number of companies, but others.
    await user.click(await checkbox('A'));
    screen.getByText(unsaved);
    await user.click(await checkbox('B'));
    await user.click(await checkbox('A'));
    expect(screen.queryByText(unsaved)).toBeNull();
  });

  it('keeps the selection when saving fails', async () => {
    shortlists.internship = ['id-A'];
    answers[PUT] = unreachable;
    const { user } = open();
    await user.click(await checkbox('B'));
    await user.click(await button(save));

    const text = await alertText();
    expect(text).toContain('Kısa liste kaydedilemedi.');
    expect(text).toContain('API yanıt vermiyor');
    expect(await ticked()).toEqual([true, true, false]);
    expect(await saved()).toEqual([expect.stringMatching(/^A/)]);

    answers = {};
    await user.click(await button(save));
    await within(await panel()).findByText(/^B/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('cannot be changed while it is being saved', async () => {
    const answer = Promise.withResolvers<unknown>();
    answers[PUT] = () => answer.promise;
    const { user } = open();
    await user.click(await checkbox('A'));
    await user.click(await button(save));

    expect((await button('Kaydediliyor…')).disabled).toBe(true);
    expect((await button('Örnek şirketlerde ara')).disabled).toBe(true);
    await user.click(await checkbox('B'));
    expect(await ticked()).toEqual([true, false, false]);

    answer.resolve(list([a]));
    await within(await panel()).findByText(/^A/);
    await user.click(await checkbox('B'));
    expect(await ticked()).toEqual([true, true, false]);
  });

  it('keeps changes that are not saved during a search', async () => {
    results.internship = [a, b];
    found = [a, b, c];
    const { user } = open();
    await user.click(await checkbox('B'));

    await user.click(await button('Örnek şirketlerde ara'));

    await card('C');
    expect(await ticked()).toEqual([false, true, false]);
  });

  it('warns that an older tab can overwrite it', async () => {
    open();

    expect((await panel()).textContent).toMatch(/eski açık bir sekme/i);
  });

  describe('before changes to it are lost', () => {
    type Step = (user: UserEvent) => Promise<void>;
    // Stands in for the dialog of the browser, which jsdom does not have.
    const ask = vi.fn<(question?: string) => boolean>();
    // The browser asks before it closes or reloads a page that cancels this event.
    const browserAsks = () =>
      !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

    const add: Step = async (user) => user.click(await checkbox('B'));
    const remove: Step = async (user) => user.click(await checkbox('A'));
    const create: Step = async (user) => {
      await user.click(await screen.findByText('Yeni kampanya'));
      await fill(user, valid);
      await user.click(await button('Kampanyayı oluştur'));
    };

    const unsaved: [string, Step, boolean[]][] = [
      ['a company was added', add, [true, true, false]],
      ['a saved company was removed', remove, [false, false, false]],
      [
        'one company has replaced another',
        async (user) => {
          await remove(user);
          await add(user);
        },
        [false, true, false],
      ],
      [
        'saving has failed',
        async (user) => {
          answers[PUT] = unreachable;
          await add(user);
          await user.click(await button(save));
          await screen.findByRole('alert');
        },
        [true, true, false],
      ],
      [
        'saving is still running',
        async (user) => {
          answers[PUT] = () => new Promise(() => {});
          await add(user);
          await user.click(await button(save));
        },
        [true, true, false],
      ],
    ];
    const asSaved: [string, Step][] = [
      ['nothing was changed', async () => {}],
      [
        'a change was taken back',
        async (user) => {
          await add(user);
          await add(user);
        },
      ],
      [
        'the changes were saved',
        async (user) => {
          await add(user);
          await user.click(await button(save));
          await within(await panel()).findByText(/^B/);
        },
      ],
    ];

    beforeEach(() => {
      shortlists.internship = ['id-A'];
      ask.mockReset();
      vi.stubGlobal('confirm', ask);
    });

    describe.each<[string, Step, string, RegExp]>([
      [
        'another campaign is chosen',
        async (user) => user.selectOptions(await pick(), 'full-time'),
        'Tam zamanlı',
        /kaydedilmemiş değişiklik.*geçmek istiyor musun/,
      ],
      [
        'a new campaign is created',
        create,
        'Yaz stajı',
        /kaydedilmemiş değişiklik.*oluşturmak istiyor musun/,
      ],
    ])('when %s', (_, leave, next, question) => {
      it.each(unsaved)(
        'asks first if %s, and nothing happens when the user declines',
        async (_, change, selection) => {
          const { user } = open();
          await change(user);
          ask.mockReturnValue(false);

          await leave(user);
          await settle();

          expect(bodiesOf('POST /api/campaigns')).toEqual([]);
          expect(ask.mock.calls).toEqual([[expect.stringMatching(question)]]);
          await screen.findByRole('heading', { name: 'Staj' });
          expect((await pick()).value).toBe('internship');
          expect(await ticked()).toEqual(selection);
        },
      );

      it('goes on when the user agrees, and drops the changes', async () => {
        const { user } = open();
        await add(user);
        ask.mockReturnValue(true);

        await leave(user);
        await screen.findByRole('heading', { name: next });

        // Nothing is unsaved over there, so leaving it needs no question.
        expect(browserAsks()).toBe(false);
        await user.selectOptions(await pick(), 'internship');
        expect(await ticked()).toEqual([true, false, false]);
        expect(ask).toHaveBeenCalledTimes(1);
        expect(bodiesOf(PUT)).toEqual([]);
      });

      it.each(asSaved)('does not ask if %s', async (_, change) => {
        const { user } = open();
        await ticked();
        await change(user);

        await leave(user);

        await screen.findByRole('heading', { name: next });
        expect(ask).not.toHaveBeenCalled();
      });
    });

    it('lets the user save them first and then create the campaign as typed', async () => {
      const { user } = open();
      await add(user);
      ask.mockReturnValue(false);
      await create(user);

      await user.click(await button(save));
      await within(await panel()).findByText(/^B/);
      await user.click(await button('Kampanyayı oluştur'));

      await screen.findByRole('heading', { name: 'Yaz stajı' });
      expect(bodiesOf('POST /api/campaigns')).toHaveLength(1);
      expect(ask).toHaveBeenCalledTimes(1);
    });

    it('keeps them when the new campaign cannot be created, and asks again', async () => {
      answers['POST /api/campaigns'] = unreachable;
      const { user } = open();
      await add(user);
      ask.mockReturnValue(true);
      await create(user);

      expect(await alertText()).toContain('Kampanya oluşturulamadı.');
      await screen.findByRole('heading', { name: 'Staj' });
      await user.click(await checkbox('C'));
      expect(await ticked()).toEqual([true, true, true]);

      await user.click(await button('Kampanyayı oluştur'));
      expect(ask).toHaveBeenCalledTimes(2);
    });

    // The question comes before the request. Later changes would be lost without one.
    it('allows no changes while a new campaign is being created', async () => {
      const answer = Promise.withResolvers<unknown>();
      answers['POST /api/campaigns'] = () => answer.promise;
      const { user } = open();
      await ticked();
      await create(user);
      await button('Oluşturuluyor…');

      await add(user);
      expect(await ticked()).toEqual([true, false, false]);

      results.new = [];
      shortlists.new = [];
      answer.resolve({ ...fullTime, id: 'new', name: 'Yaz stajı' });
      await screen.findByRole('heading', { name: 'Yaz stajı' });
      expect(ask).not.toHaveBeenCalled();
    });

    it.each(unsaved)(
      'makes the browser ask before the page closes if %s',
      async (_, change) => {
        const { user } = open();
        await change(user);

        expect(browserAsks()).toBe(true);
      },
    );

    it.each(asSaved)(
      'does not make the browser ask before the page closes if %s',
      async (_, change) => {
        const { user } = open();
        await ticked();
        await change(user);

        expect(browserAsks()).toBe(false);
      },
    );
  });
});
