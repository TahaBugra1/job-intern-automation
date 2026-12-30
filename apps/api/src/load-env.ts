import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The repo root is three levels up from both src/ and dist/.
const ROOT_ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));

// Variables that are already set win over the file.
export function loadEnv(file = ROOT_ENV_FILE): void {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}
