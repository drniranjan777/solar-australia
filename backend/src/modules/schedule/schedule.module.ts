import { Module } from '@nestjs/common';
import { ScheduleController } from './schedule.controller';
import { ScheduleService } from './schedule.service';

/**
 * schedule feature module (docs/MODULES.md row 19): C31 crew schedule (GET /schedule). Reads crew,
 * job visits and due tasks; uses the pure helpers of the assignments module (credential-free).
 */
@Module({
  controllers: [ScheduleController],
  providers: [ScheduleService],
})
export class ScheduleModule {}
