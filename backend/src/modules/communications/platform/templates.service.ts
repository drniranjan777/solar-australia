import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { AuditService } from '../../../core/audit/audit.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { rowsOf } from '../../../database/rows';
import { type MessageChannel, messageTemplates, messageTemplateVersions, notificationRules, users } from '../../../database/schema';
import { placeholdersOf, renderTemplate } from '../rendering/template-renderer';
import type { PreviewTemplateDto, PublishTemplateDto, SaveTemplateDraftDto, TemplateContentDto, UpdateDeliveryRuleDto } from './dto/communications.dto';
import type { DeliveryRuleList, DeliveryRuleView, TemplateDetail, TemplatePreview, TemplateProblem, TemplateVersionView } from './dto/communications.response';
import { COMMUNICATIONS_MANAGE } from './communication-settings.service';
import { channelsLabel, previewChannelsLabel, smsParts, timingLabel } from './labels';

type TemplateRow = typeof messageTemplates.$inferSelect;
type VersionRow = typeof messageTemplateVersions.$inferSelect;
type RuleRow = typeof notificationRules.$inferSelect;

const CONTENT_FIELDS = ['title', 'body', 'smsText', 'pushText', 'ctaLabel'] as const;
type ContentField = (typeof CONTENT_FIELDS)[number];

/** Single-brace tokens such as "{recipient.first_name}" (the syntax is {{name}}). */
const SINGLE_BRACE = /(^|[^{])\{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\}(?!\})/g;

/** Rule triggers whose "Enabled" switch stays on (S17; notification_rules.locked). */
const SIGNATURE_REQUEST_TRIGGER = 'signature_request';

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/**
 * S17 "Delivery rules" and S17-A template editing (BRD p5 "templates. Preview variables, test
 * delivery"). Templates have one draft and one published version; published wording is frozen by the
 * database (message_template_versions_immutable) and publishing archives the previous version, so
 * queued messages keep the version they were rendered from.
 */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- delivery rules

  rules(): Promise<DeliveryRuleList> {
    return this.db.tx(async (tx) => {
      const rules = await tx.select().from(notificationRules).orderBy(asc(notificationRules.name));
      const templates = await tx.select({ key: messageTemplates.key, name: messageTemplates.name }).from(messageTemplates);
      const names = new Map(templates.map((t) => [t.key, t.name]));
      const latest = rowsOf<{ trigger_key: string; status: string; queued_at: Date | string; reference: string }>(
        await tx.execute(sql`
          select distinct on (trigger_key) trigger_key, status, queued_at, reference
          from message_deliveries
          where trigger_key is not null and not is_test
          order by trigger_key, queued_at desc`),
      );
      const last = new Map(latest.map((r) => [r.trigger_key, r]));
      return { items: rules.map((r) => this.ruleView(r, names.get(r.templateKey) ?? r.templateKey, last.get(r.triggerKey))) };
    });
  }

  async updateRule(triggerKey: string, dto: UpdateDeliveryRuleDto, actor: Actor = RequestContext.requireActor()): Promise<DeliveryRuleView> {
    await this.db.tx(async (tx) => {
      const [rule] = await tx.select().from(notificationRules).where(eq(notificationRules.triggerKey, triggerKey)).limit(1).for('update');
      if (!rule) throw new NotFoundError('Delivery rule');
      if (rule.rowVersion !== dto.rowVersion) throw ConflictError.stale('delivery rule');
      if (rule.locked && !dto.enabled) throw new BusinessRuleError('RULE_LOCKED', `${rule.name} messages cannot be turned off.`);

      const errors: Record<string, string[]> = {};
      const unsupported = dto.channels.filter((c) => !rule.supportedChannels.includes(c));
      if (unsupported.length) errors.channels = [`${channelsLabel(unsupported)} is not available for ${rule.name.toLowerCase()} messages.`];
      if (dto.timing === 'after_professionals_sign' && rule.triggerKey !== SIGNATURE_REQUEST_TRIGGER) errors.timing = ['"After professionals sign" applies only to signature requests.'];
      if (dto.timing === 'before_expiry' && rule.timing !== 'before_expiry') errors.timing = ['Expiry timing applies only to expiry warnings.'];
      if (rule.timing === 'before_expiry' && dto.timing !== 'before_expiry') errors.timing = ['Expiry warnings are always sent before expiry.'];
      if (dto.timing === 'before_due' && !dto.timingHours) errors.timingHours = ['Enter how many hours before the due time (1–48).'];
      if (dto.timing === 'reminder_until_done') {
        if (!dto.remindEveryHours) errors.remindEveryHours = ['Enter the reminder interval in hours (1–72).'];
        if (dto.maxReminders === undefined || dto.maxReminders === null) errors.maxReminders = ['Enter the maximum number of reminders (0–5).'];
      }
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);

      // Every enabled channel needs wording in the published template (otherwise deliveries fail).
      const published = await this.publishedVersion(tx, rule.templateKey);
      const missing = dto.channels.filter((c) => (c === 'sms' && !published?.smsText) || (c === 'push' && !published?.pushText));
      if (missing.length) {
        throw new BusinessRuleError('TEMPLATE_CHANNEL_MISSING', `Add ${missing.map((c) => (c === 'sms' ? 'SMS' : 'push')).join(' and ')} text to the template before sending it by ${channelsLabel(missing)}.`);
      }

      const next = {
        channels: dto.channels,
        timing: dto.timing,
        timingHours: dto.timing === 'before_due' ? (dto.timingHours ?? null) : null,
        remindEveryHours: dto.timing === 'reminder_until_done' ? (dto.remindEveryHours ?? null) : null,
        maxReminders: dto.timing === 'reminder_until_done' ? (dto.maxReminders ?? null) : null,
        enabled: dto.enabled,
      };
      const updated = await tx
        .update(notificationRules)
        .set({ ...next, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: rule.rowVersion + 1 })
        .where(and(eq(notificationRules.triggerKey, triggerKey), eq(notificationRules.rowVersion, dto.rowVersion)))
        .returning({ key: notificationRules.triggerKey });
      if (!updated.length) throw ConflictError.stale('delivery rule');
      await this.audit.recordChange(
        {
          action: 'communications.rule_updated',
          entityType: 'notification_rule',
          entityId: null,
          companyId: null,
          summary: `Updated the ${rule.name} delivery rule`,
        },
        {
          triggerKey,
          channels: rule.channels,
          timing: rule.timing,
          timingHours: rule.timingHours,
          remindEveryHours: rule.remindEveryHours,
          maxReminders: rule.maxReminders,
          enabled: rule.enabled,
        },
        { triggerKey, ...next },
        tx,
      );
    });
    const list = await this.rules();
    return list.items.find((r) => r.triggerKey === triggerKey)!;
  }

  // ---------------------------------------------------------------- templates

  get(key: string, actor: Actor = RequestContext.requireActor()): Promise<TemplateDetail> {
    return this.db.tx((tx) => this.detail(tx, key, actor));
  }

  /** Renders the draft (default when one exists) or the published version with the sample values. */
  preview(key: string, which?: 'draft' | 'published'): Promise<TemplatePreview> {
    return this.db.tx(async (tx) => {
      const template = await this.template(tx, key);
      const versions = await this.versions(tx, template.id);
      const draft = versions.find((v) => v.status === 'draft');
      const published = versions.find((v) => v.status === 'published');
      const version = which === 'published' ? published : which === 'draft' ? draft : (draft ?? published);
      if (!version) throw new NotFoundError(which === 'draft' ? 'Draft' : 'Published version');
      const channels = await this.channelsOf(tx, key);
      return this.render(template, await this.knownVariables(tx), version, channels, version.status === 'draft' ? 'draft' : 'published', version.versionNo);
    });
  }

  /** Renders unsaved content (S17-A live preview, debounced). Problems are returned, not thrown. */
  previewDraft(key: string, dto: PreviewTemplateDto): Promise<TemplatePreview> {
    return this.db.tx(async (tx) => {
      const template = await this.template(tx, key);
      const channels = await this.channelsOf(tx, key);
      return this.render(template, await this.knownVariables(tx), dto.draft, channels, 'unsaved', null);
    });
  }

  async saveDraft(key: string, dto: SaveTemplateDraftDto, actor: Actor = RequestContext.requireActor()): Promise<TemplateDetail> {
    return this.db.tx(async (tx) => {
      const template = await this.template(tx, key);
      const content = this.normalise(template, dto);
      this.assertNoProblems(this.problems(template, await this.knownVariables(tx), content));
      const versions = await this.versions(tx, template.id, true);
      const draft = versions.find((v) => v.status === 'draft');
      const published = versions.find((v) => v.status === 'published');
      const now = new Date();
      if (draft) {
        if (draft.rowVersion !== dto.rowVersion) throw ConflictError.stale('template draft');
        const updated = await tx
          .update(messageTemplateVersions)
          .set({ ...content, changeNote: dto.changeNote?.trim() || null, authorId: actor.userId, updatedAt: now, rowVersion: draft.rowVersion + 1 })
          .where(and(eq(messageTemplateVersions.id, draft.id), eq(messageTemplateVersions.rowVersion, dto.rowVersion)))
          .returning({ id: messageTemplateVersions.id });
        if (!updated.length) throw ConflictError.stale('template draft');
        await this.audit.recordChange(
          { action: 'communications.template_saved', entityType: 'message_template_version', entityId: draft.id, companyId: null, summary: `Saved draft v${draft.versionNo} of "${template.name}"` },
          this.contentOf(draft),
          content,
          tx,
        );
      } else {
        // A new draft starts from the published wording; the client must have loaded "no draft" (rowVersion 0).
        if (dto.rowVersion !== 0) throw ConflictError.stale('template draft');
        const [{ value: last } = { value: 0 }] = await tx
          .select({ value: max(messageTemplateVersions.versionNo) })
          .from(messageTemplateVersions)
          .where(eq(messageTemplateVersions.templateId, template.id));
        const id = randomUUID();
        const versionNo = (last ?? 0) + 1;
        await tx.insert(messageTemplateVersions).values({
          id,
          templateId: template.id,
          versionNo,
          status: 'draft',
          ...content,
          changeNote: dto.changeNote?.trim() || null,
          basedOnVersionId: published?.id ?? null,
          authorId: actor.userId,
        });
        await this.audit.record(
          {
            action: 'communications.template_saved',
            entityType: 'message_template_version',
            entityId: id,
            companyId: null,
            summary: `Created draft v${versionNo} of "${template.name}"`,
            before: published ? this.contentOf(published) : null,
            after: { versionNo, ...content },
          },
          tx,
        );
      }
      await tx.update(messageTemplates).set({ updatedAt: now }).where(eq(messageTemplates.id, template.id));
      return this.detail(tx, key, actor);
    });
  }

  /** Publishes the draft; the previous published version is archived (messages already queued keep theirs). */
  async publish(key: string, dto: PublishTemplateDto, actor: Actor = RequestContext.requireActor()): Promise<TemplateDetail> {
    return this.db.tx(async (tx) => {
      const template = await this.template(tx, key);
      const versions = await this.versions(tx, template.id, true);
      const draft = versions.find((v) => v.status === 'draft');
      if (!draft) throw new BusinessRuleError('NO_DRAFT', 'Save a draft before publishing.');
      if (draft.rowVersion !== dto.rowVersion) throw ConflictError.stale('template draft');
      this.assertNoProblems(this.problems(template, await this.knownVariables(tx), draft));
      const channels = await this.channelsOf(tx, key);
      const missing: Record<string, string[]> = {};
      if (channels.includes('sms') && !draft.smsText) missing.smsText = ['Enter the SMS text: a delivery rule sends this template by SMS.'];
      if (channels.includes('push') && !draft.pushText) missing.pushText = ['Enter the push text: a delivery rule sends this template as a push notification.'];
      if (Object.keys(missing).length) throw new ValidationFailedError(missing);

      const now = new Date();
      const published = versions.find((v) => v.status === 'published');
      if (published) {
        await tx.update(messageTemplateVersions).set({ status: 'archived', archivedAt: now, updatedAt: now }).where(eq(messageTemplateVersions.id, published.id));
      }
      const updated = await tx
        .update(messageTemplateVersions)
        .set({ status: 'published', changeNote: dto.changeNote, publishedBy: actor.userId, publishedAt: now, updatedAt: now, rowVersion: draft.rowVersion + 1 })
        .where(and(eq(messageTemplateVersions.id, draft.id), eq(messageTemplateVersions.rowVersion, dto.rowVersion)))
        .returning({ id: messageTemplateVersions.id });
      if (!updated.length) throw ConflictError.stale('template draft');
      await tx.update(messageTemplates).set({ updatedAt: now }).where(eq(messageTemplates.id, template.id));
      await this.audit.record(
        {
          action: 'communications.template_published',
          entityType: 'message_template_version',
          entityId: draft.id,
          companyId: null,
          summary: `Published v${draft.versionNo} of "${template.name}"`,
          before: published ? { versionNo: published.versionNo, ...this.contentOf(published) } : null,
          after: { versionNo: draft.versionNo, ...this.contentOf(draft) },
          reason: dto.changeNote,
        },
        tx,
      );
      return this.detail(tx, key, actor);
    });
  }

  /** Discards the open draft (draft rows are the only deletable versions). */
  async discardDraft(key: string, rowVersion: number, actor: Actor = RequestContext.requireActor()): Promise<TemplateDetail> {
    return this.db.tx(async (tx) => {
      const template = await this.template(tx, key);
      const draft = (await this.versions(tx, template.id, true)).find((v) => v.status === 'draft');
      if (!draft) throw new NotFoundError('Draft');
      if (draft.rowVersion !== rowVersion) throw ConflictError.stale('template draft');
      await tx.delete(messageTemplateVersions).where(and(eq(messageTemplateVersions.id, draft.id), eq(messageTemplateVersions.rowVersion, rowVersion)));
      await this.audit.record(
        { action: 'communications.template_draft_discarded', entityType: 'message_template_version', entityId: draft.id, companyId: null, summary: `Discarded draft v${draft.versionNo} of "${template.name}"`, before: this.contentOf(draft) },
        tx,
      );
      return this.detail(tx, key, actor);
    });
  }

  // ---------------------------------------------------------------- helpers

  private async template(tx: Tx, key: string): Promise<TemplateRow> {
    if (!/^[a-z][a-z0-9_.]{0,119}$/.test(key)) throw new NotFoundError('Template');
    const [row] = await tx.select().from(messageTemplates).where(eq(messageTemplates.key, key)).limit(1);
    if (!row) throw new NotFoundError('Template');
    return row;
  }

  private async versions(tx: Tx, templateId: string, lock = false): Promise<VersionRow[]> {
    const q = tx
      .select()
      .from(messageTemplateVersions)
      .where(and(eq(messageTemplateVersions.templateId, templateId), inArray(messageTemplateVersions.status, ['draft', 'published'])));
    return lock ? q.for('update') : q;
  }

  private async publishedVersion(tx: Tx, key: string): Promise<VersionRow | undefined> {
    const [row] = await tx
      .select({ version: messageTemplateVersions })
      .from(messageTemplateVersions)
      .innerJoin(messageTemplates, eq(messageTemplates.id, messageTemplateVersions.templateId))
      .where(and(eq(messageTemplates.key, key), eq(messageTemplateVersions.status, 'published')))
      .limit(1);
    return row?.version;
  }

  /** Channels of every rule that sends the template (S17-A shows SMS text only when a rule includes SMS). */
  private async channelsOf(tx: Tx, key: string): Promise<MessageChannel[]> {
    const rules = await tx.select({ channels: notificationRules.channels }).from(notificationRules).where(eq(notificationRules.templateKey, key));
    const set = new Set<MessageChannel>();
    for (const r of rules) for (const c of r.channels) set.add(c);
    // Templates without a rule (auth messages) are sent by email, with SMS when they carry SMS text.
    if (!rules.length) set.add('email');
    return (['push', 'email', 'sms'] as MessageChannel[]).filter((c) => set.has(c));
  }

  /** Every variable any template allows (to tell "unknown" from "not allowed here"). */
  private async knownVariables(tx: Tx): Promise<Set<string>> {
    const rows = await tx.select({ vars: messageTemplates.allowedVariables }).from(messageTemplates);
    const known = new Set<string>(['signing.link']);
    for (const r of rows) for (const v of r.vars ?? []) known.add(v);
    return known;
  }

  private normalise(template: TemplateRow, dto: TemplateContentDto): Pick<VersionRow, ContentField> {
    const blank = (v: string | null | undefined) => (v && v.trim() ? v : null);
    return {
      title: dto.title.replace(/[\r\n]+/g, ' ').trim(),
      body: dto.body.replace(/\r\n/g, '\n').trim(),
      smsText: blank(dto.smsText)?.trim() ?? null,
      pushText: blank(dto.pushText)?.trim() ?? null,
      ctaLabel: template.hasCta ? (blank(dto.ctaLabel)?.trim() ?? null) : null,
    };
  }

  /** S17-A variable rules: unknown names, names not allowed in this template, signing links, single braces. */
  problems(template: TemplateRow, known: Set<string>, content: Partial<Record<ContentField, string | null | undefined>>): TemplateProblem[] {
    const allowed = new Set(template.allowedVariables ?? []);
    if (template.allowsSigningLink) allowed.add('signing.link');
    const out: TemplateProblem[] = [];
    for (const field of CONTENT_FIELDS) {
      const text = content[field];
      if (!text) continue;
      for (const m of text.matchAll(SINGLE_BRACE)) {
        out.push({ field, message: `Write variables with double braces, for example {{${m[2]}}}.` });
      }
      for (const name of placeholdersOf(text)) {
        if (allowed.has(name)) continue;
        if (name === 'signing.link') out.push({ field, message: 'Signing links can only be added to customer signature messages.' });
        else if (known.has(name)) out.push({ field, message: `{{${name}}} is not allowed in this template` });
        else out.push({ field, message: `Unknown variable {{${name}}}` });
      }
    }
    return out;
  }

  private assertNoProblems(problems: TemplateProblem[]): void {
    if (!problems.length) return;
    const errors: Record<string, string[]> = {};
    for (const p of problems) (errors[p.field] ??= []).push(p.message);
    throw new ValidationFailedError(errors, 'Fix the variables in the highlighted fields.');
  }

  private render(
    template: TemplateRow,
    known: Set<string>,
    content: Partial<Record<ContentField, string | null | undefined>> & { title: string; body: string },
    channels: MessageChannel[],
    source: 'draft' | 'published' | 'unsaved',
    versionNo: number | null,
  ): TemplatePreview {
    const samples = template.sampleValues ?? {};
    // Variables without a sample stay visible as {{name}} so the author sees where they appear.
    const variables: Record<string, string> = {};
    for (const field of CONTENT_FIELDS) {
      for (const name of placeholdersOf(content[field] ?? '')) variables[name] = samples[name] ?? `{{${name}}}`;
    }
    const r = (text: string | null | undefined) => (text ? renderTemplate(text, variables).trim() : null);
    const sms = r(content.smsText);
    return {
      eyebrow: template.name,
      title: r(content.title) ?? '',
      body: r(content.body) ?? '',
      smsText: sms,
      smsLength: sms ? sms.length : null,
      smsParts: sms ? smsParts(sms) : null,
      pushText: r(content.pushText),
      ctaLabel: template.hasCta ? r(content.ctaLabel) : null,
      channelsLabel: previewChannelsLabel(channels),
      personalData: template.usesPersonalData,
      source,
      versionNo,
      problems: this.problems(template, known, content),
    };
  }

  private contentOf(v: Pick<VersionRow, ContentField>): Record<string, unknown> {
    return { title: v.title, body: v.body, smsText: v.smsText, pushText: v.pushText, ctaLabel: v.ctaLabel };
  }

  private async detail(tx: Tx, key: string, actor: Actor): Promise<TemplateDetail> {
    const template = await this.template(tx, key);
    const versions = await this.versions(tx, template.id);
    const ids = versions.flatMap((v) => [v.authorId, v.publishedBy]).filter((id): id is string => !!id);
    const people = ids.length ? await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, [...new Set(ids)])) : [];
    const names = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
    const view = (v: VersionRow | undefined): TemplateVersionView | null =>
      v
        ? {
            id: v.id,
            versionNo: v.versionNo,
            status: v.status,
            title: v.title,
            body: v.body,
            smsText: v.smsText,
            pushText: v.pushText,
            ctaLabel: v.ctaLabel,
            changeNote: v.changeNote,
            authorName: v.authorId ? (names.get(v.authorId) ?? 'Former user') : null,
            publishedByName: v.publishedBy ? (names.get(v.publishedBy) ?? 'Former user') : null,
            publishedAt: iso(v.publishedAt),
            updatedAt: v.updatedAt.toISOString(),
            rowVersion: v.rowVersion,
          }
        : null;
    const rules = await tx.select({ name: notificationRules.name }).from(notificationRules).where(eq(notificationRules.templateKey, key)).orderBy(asc(notificationRules.name));
    const samples = template.sampleValues ?? {};
    const allowed = [...(template.allowedVariables ?? [])];
    if (template.allowsSigningLink && !allowed.includes('signing.link')) allowed.push('signing.link');
    return {
      key: template.key,
      name: template.name,
      description: template.description,
      audience: template.audience,
      variables: allowed.map((name) => ({ name, token: `{{${name}}}`, sample: samples[name] ?? null })),
      allowsSigningLink: template.allowsSigningLink,
      hasCta: template.hasCta,
      usesPersonalData: template.usesPersonalData,
      channels: await this.channelsOf(tx, key),
      usedBy: rules.map((r) => r.name),
      published: view(versions.find((v) => v.status === 'published')),
      draft: view(versions.find((v) => v.status === 'draft')),
      canManage: can(actor, COMMUNICATIONS_MANAGE),
    };
  }

  private ruleView(r: RuleRow, templateName: string, last: { status: string; queued_at: Date | string; reference: string } | undefined): DeliveryRuleView {
    const lastDelivery = !r.enabled
      ? 'off'
      : !last
        ? 'not_sent'
        : ['sent', 'delivered'].includes(last.status)
          ? 'sent'
          : last.status === 'retry'
            ? 'retry'
            : ['failed', 'bounced'].includes(last.status)
              ? 'failed'
              : last.status === 'cancelled'
                ? 'not_sent'
                : 'pending';
    return {
      triggerKey: r.triggerKey,
      name: r.name,
      description: r.description,
      audience: r.audience,
      channels: r.channels,
      supportedChannels: r.supportedChannels,
      channelsLabel: channelsLabel(r.channels),
      timing: r.timing,
      timingHours: r.timingHours,
      remindEveryHours: r.remindEveryHours,
      maxReminders: r.maxReminders,
      daysBefore: r.daysBefore ?? [],
      timingLabel: timingLabel({ triggerKey: r.triggerKey, timing: r.timing, timingHours: r.timingHours, remindEveryHours: r.remindEveryHours, maxReminders: r.maxReminders, daysBefore: r.daysBefore }),
      enabled: r.enabled,
      locked: r.locked,
      companyConfigurable: r.companyConfigurable,
      templateKey: r.templateKey,
      templateName,
      lastDelivery,
      lastDeliveryAt: last ? new Date(last.queued_at).toISOString() : null,
      lastDeliveryReference: last?.reference ?? null,
      rowVersion: r.rowVersion,
    };
  }
}
