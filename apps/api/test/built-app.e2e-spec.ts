import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import request from 'supertest';
import { PrismaService } from '../src/prisma.service.js';
import { resetDatabase } from './support/reset-database.js';
import { RELEASE } from './support/synthetic-overture.js';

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
  let stop = async () => {};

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

  afterEach(() => stop());

  // Starts the app with these settings in its .env file and returns its address.
  async function start(
    settings: Record<string, string> = {},
    host = '127.0.0.1',
  ): Promise<string> {
    const port = await freePort();
    const file = {
      DATABASE_URL: process.env.DATABASE_URL,
      PORT: port,
      ...settings,
    };
    writeFileSync(
      join(root, '.env'),
      Object.entries(file)
        .map(([name, value]) => `${name}=${value}\n`)
        .join(''),
    );
    const app = spawn(process.execPath, [main], {
      cwd: tmpdir(),
      env: {
        ...process.env,
        DATABASE_URL: undefined,
        PORT: undefined,
        LISTEN_HOST: undefined,
      },
    });
    const exited = once(app, 'exit');
    stop = async () => {
      app.kill();
      await exited;
    };
    let output = '';
    app.stdout.on('data', (chunk) => (output += chunk));
    app.stderr.on('data', (chunk) => (output += chunk));

    const url = `http://${host}:${port}`;
    await vi.waitFor(
      async () => {
        expect(app.exitCode, output).toBeNull();
        // The name of the app, whatever address it listens on.
        const { body } = await request(url)
          .get('/api/health')
          .set('Host', 'localhost');
        expect(body).toEqual({ status: 'ok' });
      },
      { timeout: 15_000, interval: 200 },
    );
    return url;
  }

  it('starts with the settings in the root .env file', async () => {
    const url = await start();

    const response = await fetch(`${url}/api/health`);
    expect(await response.json()).toEqual({ status: 'ok' });
  }, 30_000);

  // 127.0.0.2 is this computer as well, but only answers when the app listens on every
  // address, which the local network could then reach too.
  it.each<Record<string, string>>([{}, { LISTEN_HOST: '' }])(
    'only answers on 127.0.0.1 with %j',
    async (settings) => {
      const url = await start(settings);

      const other = url.replace('127.0.0.1', '127.0.0.2');
      await expect(fetch(`${other}/api/health`)).rejects.toThrow();
    },
    30_000,
  );

  it('listens on the address in LISTEN_HOST', async () => {
    const url = await start({ LISTEN_HOST: '::1' }, '[::1]');

    const other = url.replace('[::1]', '127.0.0.1');
    await expect(fetch(`${other}/api/health`)).rejects.toThrow();
  }, 30_000);

  const writeWebApp = () => {
    const dist = join(root, 'apps', 'web', 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<title>Built page</title>');
    writeFileSync(join(dist, 'assets', 'index.js'), 'built();');
  };

  it('serves the built web app next to the API', async () => {
    writeWebApp();
    const url = await start();

    const page = await fetch(url);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/^text\/html\b/);
    expect(await page.text()).toBe('<title>Built page</title>');

    const script = await fetch(`${url}/assets/index.js`);
    expect(script.headers.get('content-type')).toMatch(/^text\/javascript\b/);
    expect(await script.text()).toBe('built();');

    // Not the page, or a mistyped API address would look like a success.
    const unknown = await fetch(`${url}/api/unknown`);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ statusCode: 404 });
  }, 30_000);

  it('serves neither the web app nor the API at a foreign host', async () => {
    writeWebApp();
    const url = await start();

    for (const path of ['/', '/assets/index.js', '/api/health', '/unknown']) {
      const foreign = await request(url).get(path).set('Host', 'evil.example');
      expect(foreign.status, path).toBe(403);
      // Nothing of the page, and no stack trace.
      expect(foreign.body).toEqual({
        statusCode: 403,
        message: 'Open this app at 127.0.0.1 or localhost',
        error: 'Forbidden',
      });
    }
    await request(url).get('/').set('Host', 'localhost:3000').expect(200);
  }, 30_000);

  describe('the command that imports companies', () => {
    const prisma = new PrismaService();
    beforeAll(() => resetDatabase(prisma));
    afterAll(() => prisma.$disconnect());

    // This code runs first and replaces fetch, so the real service is never asked.
    const run = (code: string) => {
      const network = join(root, 'network.mjs');
      writeFileSync(network, code);
      writeFileSync(
        join(root, '.env'),
        `DATABASE_URL=${process.env.DATABASE_URL}\n`,
      );
      const command = join(root, 'apps', 'api', 'dist', 'import-overture.js');
      return spawnSync(
        process.execPath,
        ['--import', pathToFileURL(network).href, command],
        {
          cwd: tmpdir(),
          env: { ...process.env, DATABASE_URL: undefined },
          encoding: 'utf8',
        },
      );
    };

    it('stores them and tells what it has downloaded', async () => {
      const source = pathToFileURL('test/support/synthetic-overture.ts').href;

      const { status, stdout, stderr } = run(`
        import { elsewhere, place, syntheticOverture } from '${source}';
        const places = [place(), place(), elsewhere()];
        globalThis.fetch = syntheticOverture(places).send;
      `);

      expect(status, stderr).toBe(0);
      expect(stdout).toContain(`2 candidates of the release ${RELEASE}`);
      expect(stdout).toMatch(/Downloaded 0\.\d MiB of at most 200 MiB/);
      const imports = await prisma.sourceImport.findMany();
      expect(imports).toMatchObject([{ records: [{}, {}] }]);
    });

    it('fails without changing them when the source cannot be reached', async () => {
      const before = await prisma.sourceImport.findMany();

      const { status, stderr } = run(`
        globalThis.fetch = async () => { throw new TypeError('offline'); };
      `);

      expect(status).toBe(1);
      expect(stderr).toMatch(/import failed.*unchanged/i);
      expect(stderr).toContain('offline');
      expect(await prisma.sourceImport.findMany()).toEqual(before);
    });
  });
});
