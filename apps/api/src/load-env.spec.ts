import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from './load-env.js';

describe('loadEnv', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'load-env-'));
    file = join(dir, '.env');
  });

  afterEach(() => {
    delete process.env.LOAD_ENV_SPEC;
    rmSync(dir, { recursive: true });
  });

  it('sets variables from the file', () => {
    writeFileSync(file, 'LOAD_ENV_SPEC=from-file\n');

    loadEnv(file);

    expect(process.env.LOAD_ENV_SPEC).toBe('from-file');
  });

  // Tests stay off the development database only because of this.
  it('keeps a variable that is already set', () => {
    process.env.LOAD_ENV_SPEC = 'already-set';
    writeFileSync(file, 'LOAD_ENV_SPEC=from-file\n');

    loadEnv(file);

    expect(process.env.LOAD_ENV_SPEC).toBe('already-set');
  });

  it('accepts a missing file', () => {
    expect(() => loadEnv(file)).not.toThrow();
  });
});
