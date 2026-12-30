import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma.service.js';
import { resetDatabase } from './support/reset-database.js';

const FOREIGN = 'evil.example:3000';

const input = { name: 'Staj', cities: ['Ankara'], sectors: ['Yazılım'] };

// A website can point its own name at 127.0.0.1 (DNS rebinding). Its pages could then use
// this app as if it were their own, but the browser still sends the website's name.
describe('Host header', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  // Sees every request that gets past the check.
  const passed = vi.fn((_request, _response, next: () => void) => next());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = configureApp(moduleRef.createNestApplication());
    app.use(passed);
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    passed.mockClear();
    await resetDatabase(prisma);
  });

  afterAll(() => app.close());

  const api = (method: 'get' | 'post' | 'put', path: string, host: string) =>
    request(app.getHttpServer())
      [method](`/api/campaigns${path}`)
      .set('Host', host);

  // Every request that changes stored data, given a campaign with a shortlist.
  const changes: [string, (host: string, id: string) => request.Test][] = [
    ['a new campaign', (host) => api('post', '', host).send(input)],
    [
      'a search',
      (host, id) => api('post', `/${id}/searches`, host).type('json'),
    ],
    [
      'a new shortlist',
      (host, id) =>
        api('put', `/${id}/shortlist`, host).send({ companyIds: [] }),
    ],
  ];

  const createShortlisted = async () => {
    const { id } = await prisma.campaign.create({
      data: {
        ...input,
        conditions: [],
        results: {
          create: {
            company: { create: { name: 'Eski', sector: 'Yazılım' } },
            matchReasons: [],
            unknownConditions: [],
            verificationRequired: false,
            shortlistItem: { create: {} },
          },
        },
      },
    });
    return id;
  };

  const count = async () => ({
    campaigns: await prisma.campaign.count(),
    companies: await prisma.company.count(),
    shortlisted: await prisma.shortlistItem.count(),
  });

  it.each([
    'evil.example',
    FOREIGN,
    'localhost.evil.example',
    '127.0.0.1.evil.example:3000',
    'evil-localhost:3000',
    'localhost:3000.evil.example',
    '0.0.0.0:3000',
    '192.168.1.10:3000',
    '',
  ])('refuses to read at %j', async (host) => {
    await api('get', '', host).expect(403);
  });

  it.each(changes)('refuses %s at a foreign host', async (_, send) => {
    const id = await createShortlisted();

    await send(FOREIGN, id).expect(403);

    // The data alone is no proof: a change could still be on its way.
    expect(passed).not.toHaveBeenCalled();
    expect(await count()).toEqual({
      campaigns: 1,
      companies: 1,
      shortlisted: 1,
    });
  });

  // The client writes these headers itself, so they must not replace the Host.
  it.each([
    ['X-Forwarded-Host', 'localhost:3000', FOREIGN],
    ['Forwarded', 'host=localhost:3000', `host=${FOREIGN}`],
  ])('does not look at %s', async (name, local, foreign) => {
    await api('get', '', FOREIGN).set(name, local).expect(403);
    await api('get', '', 'localhost:3000').set(name, foreign).expect(200);
  });

  // compose.yaml may publish the app on another port.
  it.each([
    '127.0.0.1',
    '127.0.0.1:3000',
    'localhost',
    'localhost:8080',
    'LOCALHOST:3000',
  ])('reads and changes data at %s', async (host) => {
    const id = await createShortlisted();

    for (const [, send] of changes) {
      const { status } = await send(host, id);
      expect(status).toBeLessThan(300);
    }

    const { campaigns, companies, shortlisted } = await count();
    expect([campaigns, shortlisted]).toEqual([2, 0]);
    expect(companies).toBeGreaterThan(1);
    const { body } = await api('get', '', host).expect(200);
    expect(body).toHaveLength(2);
  });
});
