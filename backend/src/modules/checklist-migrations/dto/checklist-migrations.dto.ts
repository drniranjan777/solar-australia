import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';

export class ProposeChecklistMigrationDto {
  @ApiProperty({ format: 'uuid', description: 'Published checklist version of the same job type, newer than the pinned one.' })
  @IsUUID()
  toTemplateVersionId!: string;

  @ApiProperty({ minLength: 10, maxLength: 1000 })
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason!: string;

  @ApiProperty({ example: 2, description: 'Job revision the differences were shown for (409 STALE_VERSION).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  materialVersion!: number;
}

export class DecideChecklistMigrationDto {
  @ApiPropertyOptional({ maxLength: 1000, description: 'Required to reject.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
