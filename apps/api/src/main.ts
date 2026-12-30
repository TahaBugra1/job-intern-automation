import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';
import { loadEnv } from './load-env.js';

// The same path from src/ and dist/. It may be missing during development, where Vite
// serves the page.
const WEB_APP = fileURLToPath(new URL('../../web/dist', import.meta.url));

async function bootstrap() {
  loadEnv();
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule),
  );
  app.useStaticAssets(WEB_APP);
  await app.listen(
    process.env.PORT ?? 3000,
    // Not ??: with an empty address Node would listen on the whole network.
    process.env.LISTEN_HOST || '127.0.0.1',
  );
}
await bootstrap();
