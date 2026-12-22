import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JOB_TYPE_CODES, SETTING_CATEGORIES, SETTING_VALUE_TYPES } from '../../../../database/schema';

export class SettingPersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

export class SettingAllowedValue {
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'number' }], example: 30 })
  value!: string | number;

  @ApiProperty({ example: '30 minutes' })
  label!: string;
}

/** One typed registry entry with its current value (S21, UI-13). */
export class PlatformSettingItem {
  @ApiProperty({ example: 'security.sessionIdleMinutes' })
  key!: string;

  @ApiProperty({ example: 'Session timeout' })
  label!: string;

  @ApiProperty({ enum: SETTING_CATEGORIES })
  category!: string;

  @ApiProperty({ example: 'Security and sign-in' })
  categoryLabel!: string;

  @ApiProperty({ enum: SETTING_VALUE_TYPES })
  valueType!: string;

  /** Current value (JSON); null means "not configured yet" for nullable settings. */
  @ApiProperty({ nullable: true, oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: {} }, { type: 'object' }] })
  value!: unknown;

  @ApiProperty({ nullable: true, oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: {} }, { type: 'object' }] })
  defaultValue!: unknown;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'minutes' })
  unit!: string | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  nullable!: boolean;

  /** Pilot-locked: shown read-only with a lock (BRD p2). */
  @ApiProperty()
  locked!: boolean;

  /** Saving needs a fresh MFA check. */
  @ApiProperty()
  requiresStepUp!: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true })
  min!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  max!: number | null;

  @ApiPropertyOptional({ type: [SettingAllowedValue], nullable: true })
  allowed!: SettingAllowedValue[] | null;

  @ApiPropertyOptional({ type: SettingPersonRef, nullable: true })
  updatedBy!: SettingPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  updatedAt!: string | null;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class SettingCategoryOption {
  @ApiProperty({ enum: SETTING_CATEGORIES })
  value!: string;

  @ApiProperty({ example: 'Billing' })
  label!: string;

  @ApiProperty({ example: 12 })
  count!: number;
}

export class PlatformSettingsResponse {
  @ApiProperty({ type: [PlatformSettingItem] })
  items!: PlatformSettingItem[];

  @ApiProperty({ type: [SettingCategoryOption] })
  categories!: SettingCategoryOption[];

  /** Australian time zones offered for platform.timezone. */
  @ApiProperty({ type: [String], example: ['Australia/Melbourne'] })
  timeZones!: string[];

  /** The signed-in user holds platform.settings.manage. */
  @ApiProperty()
  canManage!: boolean;
}

export class JobTypeItem {
  @ApiProperty({ enum: JOB_TYPE_CODES })
  code!: string;

  @ApiProperty({ example: 'PV only' })
  label!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ example: 'sun' })
  icon!: string;

  @ApiProperty()
  enabled!: boolean;

  /** Restricted in the pilot (battery-only, hot water, PRC): cannot be enabled. */
  @ApiProperty()
  restricted!: boolean;

  @ApiProperty()
  sortOrder!: number;

  @ApiPropertyOptional({ type: SettingPersonRef, nullable: true })
  updatedBy!: SettingPersonRef | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

export class JobTypeList {
  @ApiProperty({ type: [JobTypeItem] })
  items!: JobTypeItem[];
}
