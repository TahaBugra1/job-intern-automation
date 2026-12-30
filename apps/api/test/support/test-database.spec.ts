import { resolveTestDatabaseUrl } from './test-database.js';

const DEV_URL = 'postgresql://basvuru:dev-secret@127.0.0.1:5433/basvuru';
const TEST_URL =
  'postgresql://basvuru_test:test-secret@127.0.0.1:5433/basvuru_test';

describe('resolveTestDatabaseUrl', () => {
  it('returns the test URL when both URLs are set', () => {
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: DEV_URL,
        TEST_DATABASE_URL: TEST_URL,
      }),
    ).toBe(TEST_URL);
  });

  it('does not fall back to DATABASE_URL when TEST_DATABASE_URL is missing', () => {
    expect(() => resolveTestDatabaseUrl({ DATABASE_URL: DEV_URL })).toThrow(
      /TEST_DATABASE_URL is not set/,
    );
  });

  it.each([
    ['the development database', DEV_URL],
    ['another database', 'postgresql://u:p@127.0.0.1:5432/postgres'],
    ['a similar name', 'postgresql://u:p@127.0.0.1:5433/basvuru_test_old'],
    ['no database', 'postgresql://u:p@127.0.0.1:5433'],
  ])('refuses a test URL that names %s', (_case, url) => {
    expect(() => resolveTestDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow(
      /must name the "basvuru_test" database/,
    );
  });

  it('refuses to run when DATABASE_URL also names the test database', () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL: 'postgresql://basvuru:p@localhost:5433/basvuru_test',
        TEST_DATABASE_URL: TEST_URL,
      }),
    ).toThrow(/DATABASE_URL names the test database/);
  });

  it.each([DEV_URL, 'not a url dev-secret'])(
    'keeps the password out of the error for %s',
    (url) => {
      let error: unknown;
      try {
        resolveTestDatabaseUrl({ TEST_DATABASE_URL: url });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(Error);
      expect(
        JSON.stringify(error, Object.getOwnPropertyNames(error)),
      ).not.toContain('dev-secret');
    },
  );
});
