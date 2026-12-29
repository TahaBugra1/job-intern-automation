import {
  type CanActivate,
  INestApplication,
  StandardSchemaValidationPipe,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request } from 'express';

// Any website can make the browser post a form here, but not JSON: the browser asks this
// API first, and as long as CORS stays off no other website is allowed. It always asks
// about PUT, PATCH and DELETE, so only POST needs this rule.
const onlyJsonPosts: CanActivate = {
  canActivate(context) {
    const { method, headers } = context.switchToHttp().getRequest<Request>();
    // Not request.is(), which finds no type when there is no body.
    const isJson = /^application\/json\s*(;|$)/i.test(
      headers['content-type'] ?? '',
    );
    if (method === 'POST' && !isJson) {
      throw new UnsupportedMediaTypeException('Send application/json');
    }
    return true;
  },
};

// Shared by main.ts and tests so both serve the same routes and check the same input.
export function configureApp<T extends INestApplication>(app: T): T {
  app.setGlobalPrefix('api');
  app.useGlobalGuards(onlyJsonPosts);
  // Only checks parameters that name a schema. Others arrive unchecked.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  return app;
}
