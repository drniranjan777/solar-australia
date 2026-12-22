import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';

/** One accepted terms version: the id and the hash of the text the user read. */
export class AcceptTermsItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'Choose the terms to accept.' })
  documentId!: string;

  @ApiProperty({ description: 'bodySha256 of the version shown (409 TERMS_CHANGED when it is no longer current).', example: 'a3f…' })
  @IsString()
  @Matches(/^[0-9a-fA-F]{64}$/, { message: 'The terms fingerprint is not valid. Reload and try again.' })
  bodySha256!: string;
}

/** POST /auth/terms/accept (BRD p2-52). */
export class AcceptTermsDto {
  @ApiProperty({ type: [AcceptTermsItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Accept at least one document.' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AcceptTermsItemDto)
  documents!: AcceptTermsItemDto[];

  @ApiPropertyOptional({ format: 'date-time', description: 'Field app: device time of the acceptance (may be offline).' })
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'Enter a valid date and time.' })
  clientRecordedAt?: string;

  @ApiPropertyOptional({ maxLength: 80, description: 'Field app: client idempotency key for offline replay.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  clientRequestId?: string;
}
