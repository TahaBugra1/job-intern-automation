import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

// Runs a compiled copy of the repo layout with its own .env, so neither a stale dist/
// nor the developer's real .env can affect the result.
describe('built application', () => {
  let root: string;
  let main: string;

  beforeAll(() => {
    // Under node_modules git ignores the copy, and it can still import its packages.
    mkdirSync('node_modules', { recursive: true });
    root = mkdtempSync(join(process.cwd(), 'node_modules', '.built-app-'));
    const api = join(root, 'apps', 'api');
    main = join(api, 'dist', 'main.js');
    execFileSync(
      process.execPath,
      [
        tsc,
        '-p',
        'tsconfig.build.json',
        '--outDir',
        join(api, 'dist'),
        '--incremental',
        'false',
      ],
      // tsc reports type errors on stdout, which a thrown error would leave out.
      { stdio: 'inherit' },
    );
    cpSync('package.json', join(api, 'package.json'));
  }, 60_000);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('starts with the settings in the root .env file', async () => {
    const port = await freePort();
    writeFileSync(
      join(root, '.env'),
      `DATABASE_URL=${process.env.DATABASE_URL}\nPORT=${port}\n`,
    );
    const app = spawn(process.execPath, [main], {
      cwd: tmpdir(),
      env: { ...process.env, DATABASE_URL: undefined, PORT: undefined },
    });
    const exited = once(app, 'exit');
    let output = '';
    app.stdout.on('data', (chunk) => (output += chunk));
    app.stderr.on('data', (chunk) => (output += chunk));

    try {
      await vi.waitFor(
        async () => {
          expect(app.exitCode, output).toBeNull();
          const response = await fetch(`http://127.0.0.1:${port}/api/health`);
          expect(await response.json()).toEqual({ status: 'ok' });
        },
        { timeout: 15_000, interval: 200 },
      );
    } finally {
      app.kill();
      await exited;
    }
  }, 30_000);
});
