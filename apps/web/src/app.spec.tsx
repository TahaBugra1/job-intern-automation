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
};
const fullTime: Campaign = {
  id: 'full-time',
  name: 'Tam zamanlı',
  cities: ['İzmir'],
  sectors: ['Lojistik'],
  conditions: [],
  resultLimit: 5,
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
  const [, , , id, resource = 'campaigns'] = path.split('/');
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
