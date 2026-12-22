import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiForbiddenResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor } from '../../common/auth/decorators';
import type { Actor, Surface } from '../../common/context/request-context';
import { NotificationListQueryDto, ReadAllNotificationsDto } from './dto/notification-query.dto';
import { NotificationPage, NotificationUnreadCount } from './dto/notification.response';
import { NotificationsService } from './notifications.service';

/**
 * The three inbox controllers share one implementation; each is bound to its surface so a session
 * of another surface is answered 403 WORKSPACE_DENIED. Every route is the caller's own inbox, so any
 * authenticated user may call it (@AuthenticatedOnly).
 */
@Injectable()
abstract class InboxController {
  protected abstract readonly surface: Surface;

  constructor(protected readonly inbox: NotificationsService) {}

  /** Own inbox, newest first. Filters: category (all, job, signature, billing, support … or field tabs tasks/signatures), unread. */
  @Get()
  @AuthenticatedOnly()
  @ApiOkResponse({ type: NotificationPage })
  @ApiForbiddenResponse({ description: 'WORKSPACE_DENIED: the session belongs to another app.' })
  list(@CurrentActor() actor: Actor, @Query() query: NotificationListQueryDto): Promise<NotificationPage> {
    return this.inbox.list(actor, this.surface, query);
  }

  /** Unread items for the header bell and tab badges. */
  @Get('unread-count')
  @AuthenticatedOnly()
  @ApiOkResponse({ type: NotificationUnreadCount })
  unreadCount(@CurrentActor() actor: Actor): Promise<NotificationUnreadCount> {
    return this.inbox.unreadCount(actor, this.surface);
  }

  /** Marks every unread item (optionally of one category) as read. */
  @Post('read-all')
  @AuthenticatedOnly()
  @HttpCode(204)
  @ApiBody({ type: ReadAllNotificationsDto, required: false })
  @ApiNoContentResponse()
  async readAll(@CurrentActor() actor: Actor, @Body() body: ReadAllNotificationsDto): Promise<void> {
    await this.inbox.markAllRead(actor, this.surface, body?.category);
  }

  /** Marks one of the caller's items as read (repeat calls are harmless). */
  @Post(':notificationId/read')
  @AuthenticatedOnly()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Not one of the caller’s notifications.' })
  async read(@CurrentActor() actor: Actor, @Param('notificationId') id: string): Promise<void> {
    await this.inbox.markRead(actor, this.surface, id);
  }
}

/** Super Admin inbox (UI-11, header bell). */
@ApiTags('Notifications')
@Controller('platform/notifications')
export class PlatformNotificationsController extends InboxController {
  protected readonly surface = 'platform' as const;
}

/** Company Admin inbox (C29, header bell). */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController extends InboxController {
  protected readonly surface = 'company' as const;
}

/** Field app alerts (M23). */
@ApiTags('Notifications')
@Controller('field/notifications')
export class FieldNotificationsController extends InboxController {
  protected readonly surface = 'field' as const;
}
