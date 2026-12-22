import { Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Actor, Surface } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { type NotificationCategory, notifications } from '../../database/schema';
import type { NotificationCategoryFilter, NotificationListQueryDto } from './dto/notification-query.dto';
import type { NotificationItem, NotificationPage, NotificationUnreadCount } from './dto/notification.response';

type Row = typeof notifications.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Field app tab names (M23) map onto categories; "all" means no filter. */
export function categoryOf(filter: NotificationCategoryFilter | undefined): NotificationCategory | null {
  if (!filter || filter === 'all') return null;
  if (filter === 'tasks') return 'job';
  if (filter === 'signatures') return 'signature';
  return filter;
}

export function toItem(row: Row): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    title: row.title,
    body: row.body,
    severity: row.severity,
    icon: row.icon,
    reference: row.reference,
    link: row.link,
    entityType: row.entityType,
    entityId: row.entityId,
    jobId: row.jobId,
    requiresAction: row.requiresAction,
    actionState: row.actionState,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const SURFACE_LABEL: Record<Surface, string> = { platform: 'Super Admin portal', company: 'Company Admin portal', field: 'field app' };

/**
 * Personal notification inboxes (C29 company, UI-11 platform, M23 field; header bells). A user only
 * ever reads and acknowledges their own items: platform inbox rows have no tenant, company and
 * field rows belong to the session's company. Read state is per row; items are never deleted here
 * (retention is a platform policy).
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Rows the actor owns in the inbox of the given surface (archived items are hidden). */
  private ownerScope(actor: Actor, surface: Surface): SQL {
    if (actor.surface !== surface) {
      throw new ForbiddenError(`This inbox is only available in the ${SURFACE_LABEL[surface]}.`, 'WORKSPACE_DENIED');
    }
    let tenant: SQL;
    if (surface === 'platform') {
      tenant = isNull(notifications.companyId);
    } else {
      if (!actor.companyId) throw new ForbiddenError('This inbox needs a company session.', 'WORKSPACE_DENIED');
      tenant = eq(notifications.companyId, actor.companyId);
    }
    return and(eq(notifications.userId, actor.userId), tenant, isNull(notifications.archivedAt))!;
  }

  async list(actor: Actor, surface: Surface, query: NotificationListQueryDto): Promise<NotificationPage> {
    const owner = this.ownerScope(actor, surface);
    const filters: SQL[] = [owner];
    const category = categoryOf(query.category);
    if (category) filters.push(eq(notifications.category, category));
    if (query.unread === true) filters.push(isNull(notifications.readAt));
    if (query.unread === false) filters.push(sql`${notifications.readAt} is not null`);
    if (query.q?.trim()) {
      const pattern = likePattern(query.q);
      filters.push(or(ilike(notifications.title, pattern), ilike(notifications.body, pattern), ilike(notifications.reference, pattern))!);
    }
    const where = and(...filters);
    const order = orderByFrom(query.sort, { createdAt: notifications.createdAt, readAt: notifications.readAt, severity: notifications.severity }, desc(notifications.createdAt));
    const { limit, offset } = offsetOf(query);

    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(notifications).where(where).orderBy(order, desc(notifications.id)).limit(limit).offset(offset);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(notifications).where(where);
      const unreadCount = await this.countUnread(tx, owner);
      return { ...paged(rows.map(toItem), Number(total), query), unreadCount };
    });
  }

  async unreadCount(actor: Actor, surface: Surface): Promise<NotificationUnreadCount> {
    const owner = this.ownerScope(actor, surface);
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select({ category: notifications.category, n: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(owner, isNull(notifications.readAt)))
        .groupBy(notifications.category);
      const byCategory: Record<string, number> = {};
      let total = 0;
      for (const r of rows) {
        byCategory[r.category] = Number(r.n);
        total += Number(r.n);
      }
      return { count: total, total, byCategory };
    });
  }

  /** Marks one of the actor's own items read; another user's or tenant's item is 404. */
  async markRead(actor: Actor, surface: Surface, id: string): Promise<void> {
    const owner = this.ownerScope(actor, surface);
    if (!UUID.test(id)) throw new NotFoundError('Notification', 'This notification was not found.');
    await this.db.tx(async (tx) => {
      const [row] = await tx
        .select({ id: notifications.id, readAt: notifications.readAt })
        .from(notifications)
        .where(and(owner, eq(notifications.id, id)))
        .limit(1);
      if (!row) throw new NotFoundError('Notification', 'This notification was not found.');
      if (row.readAt) return;
      await tx.update(notifications).set({ readAt: new Date() }).where(and(owner, eq(notifications.id, id), isNull(notifications.readAt)));
      await this.audit.record({ action: 'notification.read', entityType: 'notification', entityId: id, summary: 'Marked a notification read.' }, tx);
    });
  }

  /** Marks every unread item of the actor (optionally one category) read. Returns how many changed. */
  async markAllRead(actor: Actor, surface: Surface, filter?: NotificationCategoryFilter): Promise<number> {
    const owner = this.ownerScope(actor, surface);
    const category = categoryOf(filter);
    return this.db.tx(async (tx) => {
      const updated = await tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(owner, isNull(notifications.readAt), ...(category ? [eq(notifications.category, category)] : [])))
        .returning({ id: notifications.id });
      if (updated.length) {
        await this.audit.record(
          { action: 'notifications.read_all', entityType: 'notification', summary: `Marked ${updated.length} notifications read.`, after: { count: updated.length, category: category ?? null } },
          tx,
        );
      }
      return updated.length;
    });
  }

  private async countUnread(tx: Tx, owner: SQL): Promise<number> {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(owner, isNull(notifications.readAt)));
    return Number(n);
  }
}
