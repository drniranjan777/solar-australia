import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { NOTIFICATION_ACTION_STATES, NOTIFICATION_CATEGORIES, NOTIFICATION_SEVERITIES } from '../../../database/schema';

/** One inbox item (C29, UI-11 inbox, M23). */
export class NotificationItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  /** Dotted event type, e.g. "signature.link_expired". */
  @ApiProperty({ example: 'signature.link_expired' })
  type!: string;

  @ApiProperty({ enum: NOTIFICATION_CATEGORIES })
  category!: string;

  @ApiProperty({ example: 'Signature link expired' })
  title!: string;

  /** Context line, e.g. "SL-1038 • 09:34 AEDT". */
  @ApiProperty({ example: 'SL-1038' })
  body!: string;

  @ApiProperty({ enum: NOTIFICATION_SEVERITIES })
  severity!: string;

  /** Lucide icon name for the item mark. */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'signature' })
  icon!: string | null;

  /** Human reference ("SUP-081", "MSG-921"). */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'SUP-081' })
  reference!: string | null;

  /** Relative deep link in the receiving app. */
  @ApiPropertyOptional({ type: String, nullable: true, example: '/jobs/2b8e…/signatures' })
  link!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  entityType!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  entityId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  jobId!: string | null;

  @ApiProperty({ enum: ['none', 'approval', 'response'] })
  requiresAction!: string;

  /** Live state of the linked record, shown as the item pill. */
  @ApiProperty({ enum: NOTIFICATION_ACTION_STATES })
  actionState!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  readAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  resolvedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class NotificationPage extends PagedResponse<NotificationItem> {
  @ApiProperty({ type: [NotificationItem] })
  items!: NotificationItem[];

  /** Unread items in the whole inbox (all categories). */
  @ApiProperty({ example: 3 })
  unreadCount!: number;
}

/** Header bell and tab badges. */
export class NotificationUnreadCount {
  /** Unread items in the inbox (same as total). */
  @ApiProperty({ example: 3 })
  count!: number;

  @ApiProperty({ example: 3 })
  total!: number;

  /** Unread items per category; categories without unread items are omitted. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'integer' }, example: { job: 2, signature: 1 } })
  byCategory!: Record<string, number>;
}
