import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { NOTIFICATION_CATEGORIES } from '../../../database/schema';

/**
 * Category filter values: a notification category, "all", or the field app's tab names
 * ("tasks" = job, "signatures" = signature; M23).
 */
export const NOTIFICATION_CATEGORY_FILTERS = ['all', ...NOTIFICATION_CATEGORIES, 'tasks', 'signatures'] as const;
export type NotificationCategoryFilter = (typeof NOTIFICATION_CATEGORY_FILTERS)[number];

const toBoolean = ({ value }: { value: unknown }) => (value === 'true' || value === true || value === '1' ? true : value === 'false' || value === false || value === '0' ? false : value);

/** GET /notifications?page=&pageSize=&q=&sort=createdAt:desc&category=&unread= */
export class NotificationListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(NOTIFICATION_CATEGORY_FILTERS)
  category?: NotificationCategoryFilter;

  /** true: unread items only. */
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  unread?: boolean;
}

/** POST /notifications/read-all { category? } */
export class ReadAllNotificationsDto {
  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(NOTIFICATION_CATEGORY_FILTERS)
  category?: NotificationCategoryFilter;
}
