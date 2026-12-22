import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ScheduleQueryDto } from './dto/schedule.dto';
import { ScheduleResponse } from './dto/schedule.response';
import { ScheduleService } from './schedule.service';

@ApiTags('Schedule')
@Controller('schedule')
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Get()
  @RequirePermissions('schedule.read')
  @ApiOperation({ summary: 'C31 crew schedule: field team rows with bookings and due tasks per two-hour slot (day) or per day (week).' })
  @ApiOkResponse({ type: ScheduleResponse })
  get(@CurrentActor() actor: Actor, @Query() query: ScheduleQueryDto): Promise<ScheduleResponse> {
    return this.schedule.schedule(actor, query);
  }
}
