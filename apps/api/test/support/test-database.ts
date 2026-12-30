export const TEST_DATABASE = 'basvuru_test';

// Error messages leave the URL out because it contains the password.
export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const url = env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Copy .env.example to .env in the repo root.',
    );
  }
  if (databaseName(url) !== TEST_DATABASE) {
    throw new Error(
      `TEST_DATABASE_URL must name the "${TEST_DATABASE}" database, because tests delete its data.`,
    );
  }
  if (env.DATABASE_URL && databaseName(env.DATABASE_URL) === TEST_DATABASE) {
    throw new Error(
      'DATABASE_URL names the test database. Tests would delete your development data.',
    );
  }
  return url;
}

function databaseName(url: string): string | undefined {
  return URL.parse(url)?.pathname.slice(1);
}
