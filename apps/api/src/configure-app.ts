import { INestApplication } from '@nestjs/common';

// Shared by main.ts and tests so both serve the same routes.
export function configureApp<T extends INestApplication>(app: T): T {
  app.setGlobalPrefix('api');
  return app;
}
