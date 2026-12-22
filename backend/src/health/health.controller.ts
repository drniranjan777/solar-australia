import { Controller, Get, HttpCode, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { Public } from '../common/auth/decorators';
import { DbService } from '../database/db.service';

class HealthResponse {
  status!: 'ok';
  database!: 'ok';
  time!: string;
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  /** Liveness and database readiness for load balancers and uptime checks. */
  @Public()
  @Get()
  @HttpCode(200)
  @ApiOkResponse({ type: HealthResponse })
  async check(): Promise<HealthResponse> {
    try {
      const db = await this.db.raw();
      await db.execute(sql`select 1`);
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok', database: 'ok', time: new Date().toISOString() };
  }
}
