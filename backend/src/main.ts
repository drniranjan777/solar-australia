import 'reflect-metadata';
import { Logger, LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { config } from './config/env';
import { DbService } from './database/db.service';
import { runMigrations } from './database/migrate';
import { buildOpenApiDocument } from './openapi';

const LEVELS: Record<string, LogLevel[]> = {
  fatal: ['fatal'],
  error: ['fatal', 'error'],
  warn: ['fatal', 'error', 'warn'],
  info: ['fatal', 'error', 'warn', 'log'],
  debug: ['fatal', 'error', 'warn', 'log', 'debug'],
  trace: ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'],
};

async function bootstrap(): Promise<void> {
  const cfg = config();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: LEVELS[cfg.LOG_LEVEL] });
  configureApp(app);

  if (cfg.DATABASE_AUTO_MIGRATE || cfg.DATABASE_URL.startsWith('pglite://')) {
    await runMigrations(app.get(DbService));
    Logger.log('Database migrations are up to date', 'Bootstrap');
  }

  SwaggerModule.setup('api/docs', app, () => buildOpenApiDocument(app), {
    jsonDocumentUrl: 'api/docs-json',
    customSiteTitle: 'Solara API',
    swaggerOptions: { persistAuthorization: true, docExpansion: 'none', tagsSorter: 'alpha' },
  });

  await app.listen(cfg.PORT);
  Logger.log(`API listening on ${cfg.PUBLIC_API_URL}/${cfg.API_PREFIX} (docs: ${cfg.PUBLIC_API_URL}/api/docs)`, 'Bootstrap');
}

void bootstrap();
