import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma.service.js';
import { resetDatabase } from './support/reset-database.js';

const minimal = {
  name: 'Uzun dönem staj',
  cities: ['İstanbul', 'Ankara'],
  sectors: ['Yazılım'],
};
const tenEngineers = {
  key: 'engineerCount',
  operator: 'gte',
  value: 10,
  required: true,
};

describe('/api/campaigns', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(() => resetDatabase(prisma));
  afterAll(() => app.close());

  const get = (path = '') =>
    request(app.getHttpServer()).get(`/api/campaigns${path}`);
  const post = (body: object) =>
    request(app.getHttpServer()).post('/api/campaigns').send(body);

  // Not through the API, which chooses the time and the id itself.
  const store = (name: string, createdAt: string, id?: string) =>
    prisma.campaign.create({
      data: { ...minimal, id, name, conditions: [], createdAt },
    });

  describe('POST', () => {
    it('stores a campaign and returns it', async () => {
      const input = { ...minimal, conditions: [tenEngineers], resultLimit: 5 };

      const { body } = await post(input).expect(201);

      expect(body).toEqual({
        ...input,
        id: expect.any(String),
        createdAt: expect.any(String),
        source: 'sample',
      });
      expect(await prisma.campaign.findMany()).toEqual([
        { ...body, createdAt: new Date(body.createdAt) },
      ]);
    });

    it('assumes no conditions and a limit of 25', async () => {
      const { body } = await post(minimal).expect(201);

      expect(body).toMatchObject({ conditions: [], resultLimit: 25 });
    });

    it('accepts a limit of 100', async () => {
      const { body } = await post({ ...minimal, resultLimit: 100 }).expect(201);

      expect(body.resultLimit).toBe(100);
    });

    it.each([
      ['a list', [], /expected object/],
      ['no city', { ...minimal, cities: [] }, /^cities: /],
      ['no sector', { ...minimal, sectors: [] }, /^sectors: /],
      ['a limit of 101', { ...minimal, resultLimit: 101 }, /^resultLimit: /],
      ['a misspelled field', { ...minimal, resultLimt: 5 }, /resultLimt/],
      ['a NUL character', { ...minimal, name: 'a\0b' }, /^name: /],
      [
        'half a surrogate pair',
        { ...minimal, conditions: [{ ...tenEngineers, key: '\ud800' }] },
        /^conditions\.0\.key: /,
      ],
    ])('answers 400 to %s and stores nothing', async (_, input, message) => {
      const { body } = await post(input).expect(400);

      expect(body.message).toEqual([expect.stringMatching(message)]);
      expect(await prisma.campaign.count()).toBe(0);
    });
  });

  describe('requests from another website', () => {
    const Origin = 'https://baska-site.example';
    const form = new URLSearchParams([
      ['name', 'Staj'],
      ['cities[]', 'Ankara'],
      ['sectors[]', 'Yazılım'],
    ]).toString();

    // Everything a page may send without the browser asking this API first.
    it.each([
      ['a form', { 'Content-Type': 'application/x-www-form-urlencoded' }, form],
      [
        'a form for files',
        { 'Content-Type': 'multipart/form-data; boundary=x' },
        '--x--',
      ],
      [
        'JSON declared as text',
        { 'Content-Type': 'text/plain' },
        JSON.stringify(minimal),
      ],
      ['a request without a type', {}, undefined],
    ])('refuses %s and stores nothing', async (_, headers, body) => {
      await request(app.getHttpServer())
        .post('/api/campaigns')
        .set({ Origin, ...headers })
        .send(body)
        .expect(415);

      expect(await prisma.campaign.count()).toBe(0);
    });

    it('gives the browser no permission to send JSON', async () => {
      const { headers } = await request(app.getHttpServer())
        .options('/api/campaigns')
        .set({
          Origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        });

      expect(headers).not.toHaveProperty('access-control-allow-origin');
    });
  });

  describe('GET', () => {
    it('lists the newest campaign first', async () => {
      await store('second', '2026-02-01T10:00:00Z');
      await store('newest', '2026-03-01T10:00:00Z');
      await store('oldest', '2026-01-01T10:00:00Z');

      const { body } = await get().expect(200);

      expect(body).toMatchObject([
        { name: 'newest', createdAt: '2026-03-01T10:00:00.000Z' },
        { name: 'second' },
        { name: 'oldest' },
      ]);
    });

    // All campaigns that are older than the createdAt column share one time.
    it('lists campaigns with the same time in a fixed order', async () => {
      const id = (digit: number) =>
        `00000000-0000-4000-8000-00000000000${digit}`;
      for (const digit of [2, 3, 1]) {
        await store(`campaign ${digit}`, '2026-01-01T10:00:00Z', id(digit));
      }

      const { body } = await get().expect(200);

      expect(body).toMatchObject([{ id: id(3) }, { id: id(2) }, { id: id(1) }]);
    });
  });

  describe('GET /:id', () => {
    it('returns that campaign', async () => {
      await post({ ...minimal, name: 'other' });
      const { body: created } = await post(minimal);

      const { body } = await get(`/${created.id}`).expect(200);

      expect(body).toEqual(created);
      expect(body).toMatchObject(minimal);
    });

    it('answers 404 to an unknown id', async () => {
      const { body } = await get(`/${randomUUID()}`).expect(404);

      expect(body.message).toBe('Campaign not found');
    });

    it.each(['1', '%00'])('answers 400 to the malformed id %s', async (id) => {
      await get(`/${id}`).expect(400);
    });
  });
});
