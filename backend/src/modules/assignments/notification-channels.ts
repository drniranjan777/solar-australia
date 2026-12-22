import { sql } from 'drizzle-orm';
import type { MessageChannel } from '../../core/notifications/notifier.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';

/**
 * Out-of-app channels for a notification trigger (S17 notification rules, C34 company policies): a
 * disabled rule sends nothing; a company policy overrides the channels when the rule is company
 * configurable. In-app notifications are always created by NotifierService.
 */
export async function channelsFor(tx: Tx, companyId: string, triggerKey: string): Promise<MessageChannel[]> {
  const rule = firstRow<{ enabled: boolean; channels: MessageChannel[]; company_configurable: boolean }>(
    await tx.execute(sql`select enabled, channels, company_configurable from notification_rules where trigger_key = ${triggerKey}`),
  );
  if (!rule || !rule.enabled) return [];
  if (rule.company_configurable) {
    const policy = firstRow<{ enabled: boolean; channels: MessageChannel[] }>(
      await tx.execute(sql`select enabled, channels from notification_policies where company_id = ${companyId} and event_key = ${triggerKey} limit 1`),
    );
    if (policy) return policy.enabled ? [...(policy.channels ?? [])] : [];
  }
  return [...(rule.channels ?? [])];
}
