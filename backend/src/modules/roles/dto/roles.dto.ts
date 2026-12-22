import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const bool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);
const csv = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : Array.isArray(value) ? value : value;

export const ACCESS_SCOPES = ['company', 'assigned'] as const;
export type AccessScope = (typeof ACCESS_SCOPES)[number];

/** Lucide icon keys a role may use (C26 marks). */
export const ROLE_ICONS = ['shield', 'hard-hat', 'wrench', 'pencil-ruler', 'zap', 'clipboard-check', 'camera', 'briefcase', 'wallet', 'users', 'calendar-days', 'badge-check'] as const;

/** One permission on a role and the channels it applies on (C26 matrix cell, C50 row). */
export class RoleGrantInput {
  @ApiProperty({ example: 'evidence.capture', maxLength: 80 })
  @IsString()
  @MaxLength(80)
  permission!: string;

  @ApiProperty({ description: 'Allowed in the web portal.' })
  @IsBoolean()
  web!: boolean;

  @ApiProperty({ description: 'Allowed in the field app.' })
  @IsBoolean()
  app!: boolean;
}

/** POST /roles (C50) and the body of PUT /roles/:roleId (C26). */
export class CreateRoleDto {
  @ApiProperty({ minLength: 2, maxLength: 60, example: 'Site photographer' })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter a role name of at least 2 characters.' })
  @MaxLength(60, { message: 'Use 60 characters or fewer.' })
  @Matches(/^[\p{L}\p{N} '&()/.,+-]+$/u, { message: 'Use letters, numbers, spaces and simple punctuation only.' })
  name!: string;

  @ApiPropertyOptional({ type: String, maxLength: 200, nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'Use 200 characters or fewer.' })
  description?: string | null;

  @ApiPropertyOptional({ enum: ROLE_ICONS, nullable: true })
  @IsOptional()
  @IsIn([...ROLE_ICONS, null])
  icon?: string | null;

  @ApiProperty({ enum: ACCESS_SCOPES, description: 'C26 "Access scope": all company jobs or assigned jobs only.' })
  @IsIn(ACCESS_SCOPES)
  accessScope!: AccessScope;

  @ApiProperty({ description: 'C50 "Web access".' })
  @IsBoolean()
  webAccess!: boolean;

  @ApiProperty({ description: 'C50 "Mobile login".' })
  @IsBoolean()
  appAccess!: boolean;

  @ApiProperty({ type: [RoleGrantInput] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RoleGrantInput)
  grants!: RoleGrantInput[];
}

/** PUT /roles/:roleId (C26 "Save role"). */
export class UpdateRoleDto extends CreateRoleDto {
  @ApiProperty({ minimum: 1, description: 'rowVersion of the role being edited (409 STALE_VERSION when someone saved first).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** PUT /roles/:roleId?confirmImpact=true */
export class UpdateRoleQueryDto {
  @ApiPropertyOptional({ description: 'Apply a change that removes access members with open assignments rely on.' })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  confirmImpact?: boolean;
}

/** DELETE /roles/:roleId?rowVersion= */
export class DeleteRoleQueryDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** GET /roles/effective-permissions?roleIds=a,b&web=true&app=false (C25 preview of the chosen roles). */
export class EffectivePermissionsQueryDto {
  @ApiProperty({ type: [String], description: 'Comma-separated role ids.' })
  @Transform(csv)
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  roleIds!: string[];

  @ApiPropertyOptional({ description: 'Include web portal grants (default true).' })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  web?: boolean;

  @ApiPropertyOptional({ description: 'Include field app grants (default true).' })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  app?: boolean;
}

/** GET /roles/:roleId/effective-permissions?web=&app= */
export class RoleEffectiveQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  web?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  app?: boolean;
}
