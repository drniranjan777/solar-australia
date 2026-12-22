import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { type NotificationCategory, notifications } from '../../database/schema';
import { OutboxService } from '../outbox/outbox.service';
import { SEALED_VARIABLES_KEY, sealVariables } from './message-secrets';

export type MessageChannel = 'email' | 'sms' | 'push';
export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';

export interface NotifyInput {
  /** Recipients (users). Each gets an in-app notification. */
  userIds: string[];
  /** Tenant of the notification; defaults to the session company, null for platform notifications. */
  companyId?: string | null;
  /** Machine type used for preferences and icons, e.g. "evidence.returned". */
  type: string;
  title: string;
  body: string;
  severity?: NotificationSeverity;
  /** Relative deep link in the receiving app, e.g. /jobs/{id}/review. */
  link?: string;
  entityType?: string;
  entityId?: string;
  jobId?: string;
  requiresAction?: 'none' | 'approval' | 'response';
  /** Inbox group (C29, UI-11, M23); "system" when omitted. */
  category?: NotificationCategory;
  /** Human reference shown on the item (PRV-012, SUP-081). */
  reference?: string;
  /**
   * Idempotency key of the event (e.g. "task_due:<task>:<due time>"). A repeat creates neither a second
   * in-app item for the same person nor a second message on the same channel.
   */
  dedupeKey?: string;
  /**
   * Optional out-of-app delivery: queued on the outbox topic "message.send" and
   * delivered by the communications module using the active template for templateKey.
   */
  channels?: MessageChannel[];
  templateKey?: string;
  variables?: Record<string, string | number | null>;
}

/** A message to a person who is not (or not necessarily) a platform user, e.g. a customer signer. */
export interface DirectMessageInput {
  channel: MessageChannel;
  to: { userId?: string; email?: string; mobile?: string; name?: string };
  templateKey: string;
  variables: Record<string, string | number | null>;
  companyId?: string | null;
  relatedEntityType?: string;
  relatedEntityId?: string;
  /** Idempotency key so retries of the calling operation do not double-send. */
  dedupeKey?: string;
}

/** Outbox topic consumed by the communications module. */
export const MESSAGE_SEND_TOPIC = 'message.send';

/**
 * Creates in-app notifications and queues email/SMS/push messages in the
 * caller's transaction (BRD p12: notifications, p13: queued and retried).
 */
@Injectable()
export class NotifierService {
  constructor(
    private readonly db: DbService,
    private readonly outbox: OutboxService,
  ) {}

  async notify(input: NotifyInput, tx?: Tx): Promise<void> {
    const userIds = [...new Set(input.userIds)].filter(Boolean);
    if (!userIds.length) return;
    const ctx = RequestContext.current();
    const companyId = input.companyId !== undefined ? input.companyId : (ctx?.actor?.companyId ?? ctx?.signing?.companyId ?? null);
    const run = async (t: Tx) => {
      const rows = userIds.map((userId) => ({
        companyId,
        userId,
        type: input.type,
        category: input.category ?? ('system' as const),
        title: input.title,
        body: input.body,
        severity: input.severity ?? 'info',
        reference: input.reference ?? null,
        link: input.link ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        jobId: input.jobId ?? null,
        requiresAction: input.requiresAction ?? 'none',
        dedupeKey: input.dedupeKey ?? null,
      }));
      const insert = t.insert(notifications).values(rows);
      await (input.dedupeKey ? insert.onConflictDoNothing() : insert);
      if (input.channels?.length && input.templateKey) {
        for (const userId of userIds) {
          for (const channel of input.channels) {
            const { variables, sealed } = sealVariables(input.variables);
            await this.outbox.enqueue(
              MESSAGE_SEND_TOPIC,
              {
                channel,
                to: { userId },
                templateKey: input.templateKey,
                variables,
                ...(sealed ? { [SEALED_VARIABLES_KEY]: sealed } : {}),
                notificationType: input.type,
                relatedEntityType: input.entityType ?? null,
                relatedEntityId: input.entityId ?? null,
              },
              { companyId, ...(input.dedupeKey ? { dedupeKey: `notify:${input.dedupeKey}:${userId}:${channel}` } : {}) },
              t,
            );
          }
        }
      }
    };
    const target = tx ?? this.db.currentTx();
    await (target ? run(target) : this.db.tx(run));
  }

  async message(input: DirectMessageInput, tx?: Tx): Promise<void> {
    const ctx = RequestContext.current();
    const companyId = input.companyId !== undefined ? input.companyId : (ctx?.actor?.companyId ?? ctx?.signing?.companyId ?? null);
    // One-time codes and token links are sealed (AES-256-GCM) so outbox_events never holds a live credential in clear.
    const { variables, sealed } = sealVariables(input.variables);
    await this.outbox.enqueue(
      MESSAGE_SEND_TOPIC,
      {
        channel: input.channel,
        to: input.to,
        templateKey: input.templateKey,
        variables,
        ...(sealed ? { [SEALED_VARIABLES_KEY]: sealed } : {}),
        relatedEntityType: input.relatedEntityType ?? null,
        relatedEntityId: input.relatedEntityId ?? null,
      },
      { companyId, dedupeKey: input.dedupeKey },
      tx,
    );
  }
}
