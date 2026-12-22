/* Writes backend/openapi.json without a database connection: npm run openapi:export */
import 'reflect-metadata';
process.env.OPENAPI_EXPORT = 'true';
process.env.WORKERS_IN_PROCESS = 'false';

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { buildOpenApiDocument } from './openapi';

async function exportSpec(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] });
  configureApp(app);
  await app.init();
  const document = buildOpenApiDocument(app);
  const target = resolve(__dirname, '..', 'openapi.json');
  writeFileSync(target, JSON.stringify(document, null, 2));
  await app.close();
  // eslint-disable-next-line no-console
  console.log(`OpenAPI document written to ${target} (${Object.keys(document.paths).length} paths)`);
}

exportSpec().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
