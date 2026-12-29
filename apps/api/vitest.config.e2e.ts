import { defineConfig } from 'vitest/config';
import { loadEnv } from './src/load-env.js';
import { resolveTestDatabaseUrl } from './test/support/test-database.js';

loadEnv();

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The app reads DATABASE_URL, so under test it only ever sees the test database.
    env: { DATABASE_URL: resolveTestDatabaseUrl(process.env) },
    globalSetup: './test/support/migrate-test-database.ts',
    // All test files share that one database.
    fileParallelism: false,
  },
});
