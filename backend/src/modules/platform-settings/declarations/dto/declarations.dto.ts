import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { DECLARATION_TEMPLATE_STATUSES, SIGNER_ROLES } from '../../../../database/schema';

/** GET /platform/declarations?role=&status= */
export class DeclarationListQueryDto {
  @ApiPropertyOptional({ enum: SIGNER_ROLES })
  @IsOptional()
  @IsIn(SIGNER_ROLES)
  role?: string;

  @ApiPropertyOptional({ enum: DECLARATION_TEMPLATE_STATUSES })
  @IsOptional()
  @IsIn(DECLARATION_TEMPLATE_STATUSES)
  status?: string;
}

/** POST /platform/declarations: a new draft for a signer role, copied from the published wording. */
export class CreateDeclarationDraftDto {
  @IsIn(SIGNER_ROLES)
  role!: string;
}

/** PATCH /platform/declarations/:id (draft only). */
export class UpdateDeclarationDraftDto {
  /** 3–160 characters. */
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title?: string;

  /** Declaration wording the signer confirms (10–10,000). */
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(10000)
  body?: string;

  /** Electronic signing consent wording (BRD p17-20; 5–1,000). */
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  consentText?: string;

  /** Task codes that must be complete before this role signs (e.g. ARR-03). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @Matches(/^[A-Z]{2,5}-\d{2,3}$/, { each: true })
  prerequisiteTaskCodes?: string[];

  /** What changed (≤ 500); required to submit. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeNote?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class DeclarationVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class ReturnDeclarationDto extends DeclarationVersionDto {
  /** Why the wording goes back to the author (5–1,000). */
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  comment!: string;
}

export class ApproveDeclarationDto extends DeclarationVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class RetireDeclarationDto extends DeclarationVersionDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
