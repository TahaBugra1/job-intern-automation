import {
  type CanActivate,
  INestApplication,
  StandardSchemaValidationPipe,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

// The names this app is opened with. Any port will do, because PORT and compose.yaml can
// change it.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;

// A website can point its own name at 127.0.0.1 (DNS rebinding). The browser then lets its
// pages read and change everything here, but still sends the website's name as the Host.
// Only that header counts: anyone can write X-Forwarded-Host, and req.host may read it.
function onlyLocalHosts(
  { headers }: Request,
  response: Response,
  next: NextFunction,
) {
  if (LOCAL_HOST.test(headers.host ?? '')) return next();
  // Answered here, because outside /api a thrown error would show its stack trace.
  response.status(403).json({
    statusCode: 403,
    message: 'Open this app at 127.0.0.1 or localhost',
    error: 'Forbidden',
  });
}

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
  // Middleware and not a guard, so that it covers the web app's files too.
  app.use(onlyLocalHosts);
  app.setGlobalPrefix('api');
  app.useGlobalGuards(onlyJsonPosts);
  // Only checks parameters that name a schema. Others arrive unchecked.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  return app;
}
