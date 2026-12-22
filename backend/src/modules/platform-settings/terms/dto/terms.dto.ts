import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { TERMS_AUDIENCES, TERMS_DOCUMENT_KINDS, TERMS_DOCUMENT_STATUSES } from '../../../../database/schema';

/** GET /platform/terms?kind=&audience=&status= */
export class TermsListQueryDto {
  @ApiPropertyOptional({ enum: TERMS_DOCUMENT_KINDS })
  @IsOptional()
  @IsIn(TERMS_DOCUMENT_KINDS)
  kind?: string;

  @ApiPropertyOptional({ enum: TERMS_AUDIENCES })
  @IsOptional()
  @IsIn(TERMS_AUDIENCES)
  audience?: string;

  @ApiPropertyOptional({ enum: TERMS_DOCUMENT_STATUSES })
  @IsOptional()
  @IsIn(TERMS_DOCUMENT_STATUSES)
  status?: string;
}

/** POST /platform/terms: a new draft, copied from the published version unless a body is given. */
export class CreateTermsDraftDto {
  @IsIn(TERMS_DOCUMENT_KINDS)
  kind!: string;

  @IsIn(TERMS_AUDIENCES)
  audience!: string;

  /** 2–160 characters; defaults to the published title. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  title?: string;

  /** Markdown, ≤ 100,000 characters; defaults to the published text. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100000)
  body?: string;
}

/** PATCH /platform/terms/:id (draft only). */
export class UpdateTermsDraftDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100000)
  body?: string;

  /** Users who accepted an earlier version must accept this one again. */
  @IsOptional()
  @IsBoolean()
  requiresReacceptance?: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class PublishTermsDto {
  /** What changed, shown with the version (5–500). */
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  changeNote!: string;

  /** Acceptance is required from this instant; now or later (ISO 8601). Defaults to now. */
  @IsOptional()
  @IsISO8601({ strict: true })
  effectiveFrom?: string;

  /** Readiness item approving this text (BRD p2-52); optional when the gate is not enforced. */
  @IsOptional()
  @IsUUID()
  readinessItemId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class RetireTermsDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class TermsVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
