/*
 * Model requests (BRD p6 "A missing model creates a request to the platform team"; S08 "Model requests";
 * UI-CA-05). A company asks for a missing model or a correction; the platform reviews it and either links
 * the product that now covers it ("added") or declines with a reason. The requester is notified either
 * way; new requests notify the platform catalogue managers through the outbox.
 */
import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { type OutboxEvent, OutboxService } from '../../core/outbox/outbox.service';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, jobs, modelRequests, notifications, products, users } from '../../database/schema';
import { CATEGORY_LABELS, candidateKeyOf, MODEL_REQUEST_CREATED_TOPIC } from './catalogue.constants';
import type { CreateModelRequestDto, DeclineModelRequestDto, ModelRequestListQueryDto, ModelRequestVersionDto, ResolveModelRequestDto } from './dto/model-request.dto';
import type { ModelRequestItem, ModelRequestPage } from './dto/model-request.response';

type Row = typeof modelRequests.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING = ['open', 'in_review'] as const;

interface CreatedPayload {
  modelRequestId: string;
  [key: string]: unknown;
}

function nameOf(u: { firstName: string | null; lastName: string | null } | undefined | null): string {
  return [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim() || 'Unknown user';
}

@Injectable()
export class ModelRequestsService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifier: NotifierService,
    private readonly references: ReferenceService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<CreatedPayload>(MODEL_REQUEST_CREATED_TOPIC, (event) => this.notifyPlatform(event));
  }

  // ------------------------------------------------------------------ company (UI-CA-05, C05)

  async create(actor: Actor, dto: CreateModelRequestDto, idempotencyKey?: string): Promise<ModelRequestItem> {
    const companyId = actor.companyId!;
    const kind = dto.kind ?? 'missing';
    if (kind === 'correction' && !dto.productId) throw ValidationFailedError.field('productId', 'Choose the catalogue record to correct.');
    const brand = dto.brand.trim();
    const model = dto.model.trim();
    const manufacturer = dto.manufacturer?.trim() || null;
    const variant = dto.variant?.trim() || null;
    return this.db.tx(async (tx) => {
      if (dto.jobId) {
        const [job] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, dto.jobId), eq(jobs.companyId, companyId))).limit(1);
        if (!job) throw ValidationFailedError.field('jobId', 'Choose one of your jobs.');
      }
      if (dto.productId) {
        // Drafts are invisible in company scope (RLS), so only published records can be corrected.
        const [target] = await tx.select({ id: products.id }).from(products).where(eq(products.id, dto.productId)).limit(1);
        if (!target) throw ValidationFailedError.field('productId', 'This catalogue record was not found.');
      }
      if (kind === 'missing') {
        const existing = await this.findCatalogueMatch(tx, dto.category, manufacturer ?? brand, brand, model, variant);
        if (existing) {
          throw new ConflictError('PRODUCT_EXISTS', `${existing.manufacturer} ${existing.model} is already in the catalogue.`, { productId: existing.id });
        }
        const [open] = await tx
          .select({ id: modelRequests.id, reference: modelRequests.reference })
          .from(modelRequests)
          .where(
            and(
              eq(modelRequests.companyId, companyId),
              eq(modelRequests.kind, 'missing'),
              eq(modelRequests.category, dto.category),
              inArray(modelRequests.status, [...PENDING]),
              sql`lower(btrim(${modelRequests.brand})) = lower(${brand})`,
              sql`lower(btrim(${modelRequests.model})) = lower(${model})`,
              sql`lower(btrim(coalesce(${modelRequests.variant}, ''))) = lower(${variant ?? ''})`,
            ),
          )
          .limit(1);
        if (open) throw new ConflictError('REQUEST_EXISTS', `Your team already requested this model (${open.reference}).`, { modelRequestId: open.id, reference: open.reference });
      }
      const reference = await this.references.next('catalogue.model_request', 'MR', { pad: 4 }, tx);
      const id = randomUUID();
      await tx.insert(modelRequests).values({
        id,
        reference,
        companyId,
        requestedBy: actor.userId,
        kind,
        category: dto.category,
        manufacturer,
        brand,
        model,
        variant,
        listingId: dto.listingId?.trim() || null,
        notes: dto.notes?.trim() || null,
        jobId: dto.jobId ?? null,
        targetProductId: dto.productId ?? null,
        idempotencyKey: idempotencyKey ?? null,
      });
      await this.audit.record({
        action: 'catalogue.model_requested',
        entityType: 'model_request',
        entityId: id,
        jobId: dto.jobId ?? null,
        summary: `Requested ${kind === 'correction' ? 'a correction to' : 'a missing model'} ${brand} ${model} (${reference})`,
        after: { reference, kind, category: dto.category, brand, model, variant, listingId: dto.listingId ?? null },
      });
      await this.outbox.enqueue(MODEL_REQUEST_CREATED_TOPIC, { modelRequestId: id }, { companyId, dedupeKey: `model_request.created:${id}` }, tx);
      return this.loadItem(tx, id, { companyId, withCompany: false });
    });
  }

  async listForCompany(actor: Actor, query: ModelRequestListQueryDto): Promise<ModelRequestPage> {
    return this.list(query, actor.companyId!);
  }

  async getForCompany(actor: Actor, id: string): Promise<ModelRequestItem> {
    if (!UUID.test(id)) throw new NotFoundError('Model request', 'This model request was not found.');
    return this.db.tx((tx) => this.loadItem(tx, id, { companyId: actor.companyId!, withCompany: false }));
  }

  // ------------------------------------------------------------------ platform (S08 "Model requests")

  async listForPlatform(query: ModelRequestListQueryDto): Promise<ModelRequestPage> {
    return this.list(query, null);
  }

  async getForPlatform(id: string): Promise<ModelRequestItem> {
    if (!UUID.test(id)) throw new NotFoundError('Model request', 'This model request was not found.');
    return this.db.tx((tx) => this.loadItem(tx, id, { companyId: null, withCompany: true }));
  }

  async startReview(actor: Actor, id: string, dto: ModelRequestVersionDto): Promise<ModelRequestItem> {
    return this.db.tx(async (tx) => {
      const row = await this.loadRow(tx, id);
      if (row.status !== 'open') throw new BusinessRuleError('REQUEST_NOT_OPEN', 'Only an open request can be taken into review.');
      const updated = await tx
        .update(modelRequests)
        .set({ status: 'in_review', reviewStartedBy: actor.userId, reviewStartedAt: new Date(), updatedAt: new Date(), rowVersion: sql`${modelRequests.rowVersion} + 1` })
        .where(and(eq(modelRequests.id, id), eq(modelRequests.rowVersion, dto.rowVersion)))
        .returning({ id: modelRequests.id });
      assertUpdated(updated);
      await this.audit.record({
        action: 'catalogue.model_request.review_started',
        entityType: 'model_request',
        entityId: id,
        companyId: row.companyId,
        summary: `Started reviewing ${row.reference} (${row.brand} ${row.model})`,
        before: { status: row.status },
        after: { status: 'in_review' },
      });
      return this.loadItem(tx, id, { companyId: null, withCompany: true });
    });
  }

  async decline(actor: Actor, id: string, dto: DeclineModelRequestDto): Promise<ModelRequestItem> {
    return this.db.tx(async (tx) => {
      const row = await this.loadRow(tx, id);
      if (!(PENDING as readonly string[]).includes(row.status)) throw new BusinessRuleError('REQUEST_RESOLVED', 'This request has already been resolved.');
      const reason = dto.reason.trim();
      const now = new Date();
      const updated = await tx
        .update(modelRequests)
        .set({ status: 'rejected', resolutionNote: reason, resolvedBy: actor.userId, resolvedAt: now, updatedAt: now, rowVersion: sql`${modelRequests.rowVersion} + 1` })
        .where(and(eq(modelRequests.id, id), eq(modelRequests.rowVersion, dto.rowVersion)))
        .returning({ id: modelRequests.id });
      assertUpdated(updated);
      await this.audit.record({
        action: 'catalogue.model_request.declined',
        entityType: 'model_request',
        entityId: id,
        companyId: row.companyId,
        summary: `Declined ${row.reference} (${row.brand} ${row.model})`,
        reason,
        before: { status: row.status },
        after: { status: 'rejected' },
      });
      await this.notifyRequester(tx, row, 'rejected', reason, null);
      return this.loadItem(tx, id, { companyId: null, withCompany: true });
    });
  }

  async resolve(actor: Actor, id: string, dto: ResolveModelRequestDto): Promise<ModelRequestItem> {
    return this.db.tx(async (tx) => {
      const row = await this.loadRow(tx, id);
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('model request');
      await this.resolveWithProduct(tx, actor, id, dto.productId, dto.note ?? null);
      return this.loadItem(tx, id, { companyId: null, withCompany: true });
    });
  }

  /**
   * Marks a pending request "added" with the product that covers it (also used by "Create product" from a
   * request) and notifies the requester. The product must be published (not a draft) so the company can see it.
   */
  async resolveWithProduct(tx: Tx, actor: Actor, id: string, productId: string, note: string | null): Promise<void> {
    const row = await this.loadRow(tx, id);
    if (!(PENDING as readonly string[]).includes(row.status)) throw new BusinessRuleError('REQUEST_RESOLVED', 'This request has already been resolved.');
    const [product] = await tx.select({ id: products.id, status: products.status, manufacturer: products.manufacturer, model: products.model }).from(products).where(eq(products.id, productId)).limit(1);
    if (!product) throw ValidationFailedError.field('productId', 'This product was not found.');
    if (product.status === 'draft') {
      throw new BusinessRuleError('PRODUCT_NOT_PUBLISHED', 'Publish the product (Active) before resolving the request, so the company can select it.');
    }
    const now = new Date();
    const resolutionNote = note?.trim() || `Added to the catalogue as ${product.manufacturer} ${product.model}.`;
    const updated = await tx
      .update(modelRequests)
      .set({ status: 'added', productId, resolutionNote, resolvedBy: actor.userId, resolvedAt: now, updatedAt: now, rowVersion: sql`${modelRequests.rowVersion} + 1` })
      .where(and(eq(modelRequests.id, id), eq(modelRequests.rowVersion, row.rowVersion)))
      .returning({ id: modelRequests.id });
    assertUpdated(updated);
    await this.audit.record({
      action: 'catalogue.model_request.resolved',
      entityType: 'model_request',
      entityId: id,
      companyId: row.companyId,
      summary: `Resolved ${row.reference} with ${product.manufacturer} ${product.model}`,
      before: { status: row.status },
      after: { status: 'added', productId },
    });
    await this.notifyRequester(tx, row, 'added', resolutionNote, productId);
  }

  // ------------------------------------------------------------------ internals

  private async list(query: ModelRequestListQueryDto, companyId: string | null): Promise<ModelRequestPage> {
    const base: SQL[] = [];
    if (companyId) base.push(eq(modelRequests.companyId, companyId));
    if (query.category) base.push(eq(modelRequests.category, query.category));
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      base.push(or(ilike(modelRequests.reference, p), ilike(modelRequests.brand, p), ilike(modelRequests.model, p), ilike(modelRequests.manufacturer, p))!);
    }
    const filters = [...base];
    if (query.status === 'pending') filters.push(inArray(modelRequests.status, [...PENDING]));
    else if (query.status) filters.push(eq(modelRequests.status, query.status));
    const where = filters.length ? and(...filters) : undefined;
    const order = orderByFrom(query.sort, { createdAt: modelRequests.createdAt, reference: modelRequests.reference, status: modelRequests.status }, desc(modelRequests.createdAt));
    const { limit, offset } = offsetOf(query);
    return this.db.tx(async (tx) => {
      const ids = await tx.select({ id: modelRequests.id }).from(modelRequests).where(where).orderBy(order, desc(modelRequests.id)).limit(limit).offset(offset);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(modelRequests).where(where);
      const countRows = await tx
        .select({ status: modelRequests.status, n: sql<number>`count(*)::int` })
        .from(modelRequests)
        .where(base.length ? and(...base) : undefined)
        .groupBy(modelRequests.status);
      const counts = { open: 0, in_review: 0, added: 0, rejected: 0 };
      for (const r of countRows) counts[r.status] = Number(r.n);
      const items = await this.loadItems(tx, ids.map((r) => r.id), { withCompany: companyId === null });
      return { ...paged(items, Number(total), query), counts };
    });
  }

  private async loadRow(tx: Tx, id: string): Promise<Row> {
    if (!UUID.test(id)) throw new NotFoundError('Model request', 'This model request was not found.');
    const [row] = await tx.select().from(modelRequests).where(eq(modelRequests.id, id)).for('update').limit(1);
    if (!row) throw new NotFoundError('Model request', 'This model request was not found.');
    return row;
  }

  private async loadItem(tx: Tx, id: string, scope: { companyId: string | null; withCompany: boolean }): Promise<ModelRequestItem> {
    const [row] = await tx
      .select({ id: modelRequests.id })
      .from(modelRequests)
      .where(and(eq(modelRequests.id, id), ...(scope.companyId ? [eq(modelRequests.companyId, scope.companyId)] : [])))
      .limit(1);
    if (!row) throw new NotFoundError('Model request', 'This model request was not found.');
    const [item] = await this.loadItems(tx, [id], { withCompany: scope.withCompany });
    return item;
  }

  private async loadItems(tx: Tx, ids: string[], options: { withCompany: boolean }): Promise<ModelRequestItem[]> {
    if (!ids.length) return [];
    const rows = await tx
      .select({
        r: modelRequests,
        firstName: users.firstName,
        lastName: users.lastName,
        jobNumber: jobs.jobNumber,
        companyCode: companies.code,
        companyName: companies.tradingName,
      })
      .from(modelRequests)
      .leftJoin(users, eq(users.id, modelRequests.requestedBy))
      .leftJoin(jobs, eq(jobs.id, modelRequests.jobId))
      .leftJoin(companies, eq(companies.id, modelRequests.companyId))
      .where(inArray(modelRequests.id, ids));
    const byId = new Map(rows.map((x) => [x.r.id, x]));
    return ids
      .map((id) => byId.get(id))
      .filter((x): x is NonNullable<typeof x> => !!x)
      .map(({ r, firstName, lastName, jobNumber, companyCode, companyName }) => ({
        id: r.id,
        reference: r.reference,
        kind: r.kind,
        category: r.category,
        manufacturer: r.manufacturer,
        brand: r.brand,
        model: r.model,
        variant: r.variant,
        listingId: r.listingId,
        notes: r.notes,
        jobId: r.jobId,
        jobNumber: jobNumber ?? null,
        targetProductId: r.targetProductId,
        status: r.status,
        resolutionNote: r.resolutionNote,
        productId: r.productId,
        requestedBy: { id: r.requestedBy, name: nameOf({ firstName, lastName }) },
        company: options.withCompany && companyCode ? { id: r.companyId, code: companyCode, tradingName: companyName ?? '' } : null,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
        rowVersion: r.rowVersion,
      }));
  }

  /** Active (or retired) catalogue record with the same identity; drafts are not visible to companies. */
  private async findCatalogueMatch(tx: Tx, category: string, manufacturer: string, brand: string, model: string, variant: string | null) {
    const keys = [candidateKeyOf(category, manufacturer, model, variant), candidateKeyOf(category, brand, model, variant)];
    const [row] = await tx
      .select({ id: products.id, manufacturer: products.manufacturer, model: products.model })
      .from(products)
      .where(and(inArray(products.candidateKey, keys), eq(products.status, 'active')))
      .limit(1);
    return row ?? null;
  }

  private async notifyRequester(tx: Tx, row: Row, outcome: 'added' | 'rejected', note: string, productId: string | null): Promise<void> {
    await this.notifier.notify(
      {
        userIds: [row.requestedBy],
        companyId: row.companyId,
        type: outcome === 'added' ? 'catalogue.model_request_added' : 'catalogue.model_request_declined',
        title: outcome === 'added' ? `${row.brand} ${row.model} is in the catalogue` : `Model request ${row.reference} declined`,
        body: outcome === 'added' ? `${row.reference} • ${CATEGORY_LABELS[row.category]}` : `${row.reference} • ${note}`,
        severity: outcome === 'added' ? 'success' : 'warning',
        link: productId ? `/catalogue/${productId}` : '/catalogue?tab=requests',
        entityType: 'model_request',
        entityId: row.id,
        jobId: row.jobId ?? undefined,
      },
      tx,
    );
  }

  /** Outbox handler: tells the platform catalogue managers that a company asked for a model. */
  private async notifyPlatform(event: OutboxEvent<CreatedPayload>): Promise<void> {
    await this.db.systemTx(async (tx) => {
      const [row] = await tx
        .select({ r: modelRequests, companyName: companies.tradingName })
        .from(modelRequests)
        .innerJoin(companies, eq(companies.id, modelRequests.companyId))
        .where(eq(modelRequests.id, event.payload.modelRequestId))
        .limit(1);
      if (!row || !(PENDING as readonly string[]).includes(row.r.status)) return;
      const recipients = rowsOf<{ user_id: string }>(
        await tx.execute(sql`
          select distinct pm.user_id
          from platform_memberships pm
          join role_permissions rp on rp.role_id = pm.role_id
          join users u on u.id = pm.user_id
          where pm.status = 'active' and u.status = 'active' and rp.permission = 'platform.catalogue.manage'`),
      );
      if (!recipients.length) return;
      await tx
        .insert(notifications)
        .values(
          recipients.map((r) => ({
            companyId: null,
            userId: r.user_id,
            type: 'catalogue.model_requested',
            category: 'catalogue' as const,
            title: row.r.kind === 'correction' ? 'Catalogue correction requested' : 'Missing model requested',
            body: `${row.companyName} • ${row.r.brand} ${row.r.model}`,
            severity: 'info' as const,
            icon: 'inbox',
            reference: row.r.reference,
            link: '/catalogue?modelRequests=open',
            entityType: 'model_request',
            entityId: row.r.id,
            requiresAction: 'response' as const,
            actionState: 'open' as const,
            audiencePermission: 'platform.catalogue.manage',
            dedupeKey: `model_request:${row.r.id}`,
          })),
        )
        .onConflictDoNothing();
    });
  }
}
