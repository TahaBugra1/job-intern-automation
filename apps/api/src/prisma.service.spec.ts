import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // pg would otherwise fall back to localhost:5432, which may be another PostgreSQL.
  it.each([undefined, ''])('refuses DATABASE_URL=%j', (value) => {
    vi.stubEnv('DATABASE_URL', value);

    expect(() => new PrismaService()).toThrow(/DATABASE_URL is not set/);
  });
});
