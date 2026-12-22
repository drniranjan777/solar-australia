import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** POST /jobs/:jobId/reports: generate the final pack of a settled export (retry-safe, never charges). */
export class GeneratePackDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Settled billing event of the approved revision (defaults to the live one).' })
  @IsOptional()
  @IsUUID()
  billingEventId?: string;
}
