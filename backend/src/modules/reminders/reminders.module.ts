import { Module } from '@nestjs/common';
import { RemindersService } from './reminders.service';

/** reminders feature module: scheduled reminders for tasks, corrections, signatures, documents and plan expiry. */
@Module({ providers: [RemindersService], exports: [RemindersService] })
export class RemindersModule {}
