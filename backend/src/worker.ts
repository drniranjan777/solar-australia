/*
 * Background worker: outbox delivery (email, SMS, push, PDF generation, provider
 * calls) and scheduled jobs. Run alongside the API with WORKERS_IN_PROCESS=false
 * on the API instances: node dist/worker.js
 */
import 'reflect-metadata';
process.env.WORKERS_IN_PROCESS = 'true';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function startWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['fatal', 'error', 'warn', 'log'] });
  app.enableShutdownHooks();
  Logger.log('Worker started: outbox delivery and scheduled jobs are running', 'Worker');
}

startWorker().catch((err) => {
  Logger.error(err, 'Worker');
  process.exit(1);
});
