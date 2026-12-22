import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { sessions, termsAcceptances, termsDocuments, type SessionSurface } from '../../database/schema';
import { AuthError } from './auth.errors';
import type { AcceptTermsItemDto } from './dto/terms.dto';
import type { TermsDocumentResponse, TermsStatusResponse } from './responses/terms.response';

/** Surfaces where outstanding terms block the session (BRD p2-52). Field enforcement ships with Phase 4. */
export const TERMS_ENFORCED_SURFACES: ReadonlySet<SessionSurface> = new Set<SessionSurface>(['platform', 'company']);

/** terms_documents.audience values that apply to a surface ('all' applies everywhere). */
export const TERMS_SURFACE_AUDIENCES: Record<SessionSurface, readonly string[]> = {
  platform: ['all', 'platform_staff'],
  company: ['all', 'company_users'],
  field: ['all', 'field_users'],
};

export const TERMS_KIND_TITLES: Record<string, string> = { terms_of_use: 'Terms of use', privacy_notice: 'Privacy notice' };

export type TermsDocumentRow = typeof termsDocuments.$inferSelect;

/** The 403 every non-exempt route answers while the session still has to accept the current terms. */
export function termsRequiredError(documents: ReadonlyArray<Pick<TermsDocumentRow, 'id' | 'kind' | 'title' | 'versionNo'>>): AuthError {
  return new AuthError(403, 'TERMS_ACCEPTANCE_REQUIRED', 'Read and accept the updated terms to continue.', {
    documents: documents.map((d) => ({ id: d.id, kind: d.kind, title: d.title, versionNo: d.versionNo })),
  });
}

/**
 * Published terms the user has not accepted on a surface (BRD p2-52): published, effective by `at`,
 * for the surface's audiences, with no acceptance of that version and either requiring re-acceptance
 * or never accepted in any earlier version of the same kind and audience.
 */
export async function outstandingTerms(tx: Tx, userId: string, surface: SessionSurface, at: Date = new Date()): Promise<TermsDocumentRow[]> {
  const published = await tx
    .select()
    .from(termsDocuments)
    .where(
      and(
        eq(termsDocuments.status, 'published'),
        inArray(termsDocuments.audience, [...TERMS_SURFACE_AUDIENCES[surface]] as Array<TermsDocumentRow['audience']>),
        lte(termsDocuments.effectiveFrom, at),
      ),
    )
    .orderBy(asc(termsDocuments.kind), asc(termsDocuments.audience));
  if (!published.length) return [];
  const accepted = await tx
    .select({ documentId: termsAcceptances.termsDocumentId, kind: termsDocuments.kind, audience: termsDocuments.audience })
    .from(termsAcceptances)
    .innerJoin(termsDocuments, eq(termsDocuments.id, termsAcceptances.termsDocumentId))
    .where(eq(termsAcceptances.userId, userId));
  const acceptedIds = new Set(accepted.map((a) => a.documentId));
  const acceptedSeries = new Set(accepted.map((a) => `${a.kind}:${a.audience}`));
  return published.filter((d) => !acceptedIds.has(d.id) && (d.requiresReacceptance || !acceptedSeries.has(`${d.kind}:${d.audience}`)));
}

/** Outstanding terms that block this session: effective when the session started, on an enforced surface. */
export function blockingTerms(outstanding: readonly TermsDocumentRow[], surface: SessionSurface, sessionCreatedAt: Date): TermsDocumentRow[] {
  if (!TERMS_ENFORCED_SURFACES.has(surface)) return [];
  return outstanding.filter((d) => d.effectiveFrom && d.effectiveFrom.getTime() <= sessionCreatedAt.getTime());
}

export interface RecordAcceptanceContext {
  userId: string;
  surface: SessionSurface;
  companyId: string | null;
  membershipId: string | null;
  deviceId: string | null;
  actorLabel: string;
  clientRecordedAt?: Date | null;
  clientRequestId?: string | null;
}

/**
 * Terms of use acceptance (BRD p2-52; docs/contracts/auth.md "Terms of use"). Users accept the current
 * published version for their surface; each acceptance records the version, its text hash, the surface,
 * company, membership, device, IP and user agent, and is audited. Web sessions are blocked until they
 * accept (TermsAcceptanceInterceptor); the field app reads and records through the same endpoints.
 */
@Injectable()
export class TermsAcceptanceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** GET /auth/terms */
  async status(actor: Actor = RequestContext.requireActor()): Promise<TermsStatusResponse> {
    return this.db.tx(async (tx) => {
      const outstanding = await outstandingTerms(tx, actor.userId, actor.surface);
      const createdAt = await this.sessionCreatedAt(tx, actor.sessionId);
      const blocking = blockingTerms(outstanding, actor.surface, createdAt);
      const current = await tx
        .select()
        .from(termsDocuments)
        .where(
          and(
            eq(termsDocuments.status, 'published'),
            inArray(termsDocuments.audience, [...TERMS_SURFACE_AUDIENCES[actor.surface]] as Array<TermsDocumentRow['audience']>),
            lte(termsDocuments.effectiveFrom, new Date()),
          ),
        )
        .orderBy(asc(termsDocuments.kind), asc(termsDocuments.audience));
      const acceptances = current.length
        ? await tx
            .select({ documentId: termsAcceptances.termsDocumentId, acceptedAt: termsAcceptances.acceptedAt })
            .from(termsAcceptances)
            .where(and(eq(termsAcceptances.userId, actor.userId), inArray(termsAcceptances.termsDocumentId, current.map((d) => d.id))))
        : [];
      const acceptedAt = new Map(acceptances.map((a) => [a.documentId, a.acceptedAt]));
      const outstandingIds = new Set(outstanding.map((d) => d.id));
      return {
        required: blocking.length > 0,
        enforced: TERMS_ENFORCED_SURFACES.has(actor.surface),
        documents: current.map((d) => toDocument(d, !outstandingIds.has(d.id), acceptedAt.get(d.id) ?? null)),
      };
    });
  }

  /** POST /auth/terms/accept */
  async accept(
    items: AcceptTermsItemDto[],
    options: { clientRecordedAt?: string | null; clientRequestId?: string | null } = {},
    actor: Actor = RequestContext.requireActor(),
  ): Promise<TermsStatusResponse> {
    if (!items.length) throw ValidationFailedError.field('documents', 'Accept at least one document.');
    if (actor.surface !== 'platform' && (!actor.companyId || !actor.membershipId)) throw new NotFoundError('Terms');
    await this.db.tx(async (tx) => {
      const outstanding = await outstandingTerms(tx, actor.userId, actor.surface);
      await this.record(tx, items, outstanding, {
        userId: actor.userId,
        surface: actor.surface,
        companyId: actor.surface === 'platform' ? null : (actor.companyId ?? null),
        membershipId: actor.surface === 'platform' ? null : (actor.membershipId ?? null),
        deviceId: actor.deviceId ?? null,
        actorLabel: actor.name,
        clientRecordedAt: options.clientRecordedAt ? new Date(options.clientRecordedAt) : null,
        clientRequestId: options.clientRequestId ?? null,
      });
    });
    return this.status(actor);
  }

  /**
   * Validates the accepted versions against the outstanding ones and writes one acceptance per new
   * version (idempotent: an already accepted version is skipped). Used by POST /auth/terms/accept and by
   * invitation acceptance.
   */
  async record(tx: Tx, items: readonly AcceptTermsItemDto[], outstanding: readonly TermsDocumentRow[], ctx: RecordAcceptanceContext): Promise<TermsDocumentRow[]> {
    const ids = [...new Set(items.map((i) => i.documentId))];
    const docs = ids.length ? await tx.select().from(termsDocuments).where(inArray(termsDocuments.id, ids)) : [];
    const byId = new Map(docs.map((d) => [d.id, d]));
    const audiences = TERMS_SURFACE_AUDIENCES[ctx.surface];
    const written: TermsDocumentRow[] = [];
    for (const item of items) {
      const doc = byId.get(item.documentId);
      if (!doc || !audiences.includes(doc.audience)) throw new NotFoundError('Terms', 'We can’t find these terms.');
      if (doc.status !== 'published' || doc.bodySha256 !== item.bodySha256.toLowerCase()) {
        throw new ConflictError('TERMS_CHANGED', 'These terms have been updated. Read the current version and accept it.', { documentId: doc.id });
      }
      if (!outstanding.some((o) => o.id === doc.id)) continue; // already accepted (idempotent retry)
      if (written.some((w) => w.id === doc.id)) continue;
      const store = RequestContext.current();
      const inserted = await tx
        .insert(termsAcceptances)
        .values({
          termsDocumentId: doc.id,
          userId: ctx.userId,
          companyId: ctx.companyId,
          membershipId: ctx.membershipId,
          deviceId: ctx.deviceId,
          surface: ctx.surface,
          bodySha256: doc.bodySha256,
          clientRecordedAt: ctx.clientRecordedAt ?? null,
          clientRequestId: ctx.clientRequestId ? `${ctx.clientRequestId}:${doc.id}` : null,
          ip: store?.ip ?? null,
          userAgent: store?.userAgent ? store.userAgent.slice(0, 500) : null,
        })
        .onConflictDoNothing()
        .returning({ id: termsAcceptances.id });
      if (!inserted.length) continue;
      written.push(doc);
      await this.audit.record(
        {
          action: 'auth.terms_accepted',
          entityType: 'terms_document',
          entityId: doc.id,
          companyId: ctx.companyId,
          actorType: 'user',
          actorUserId: ctx.userId,
          actorLabel: ctx.actorLabel,
          module: 'security',
          summary: `${ctx.actorLabel} accepted ${TERMS_KIND_TITLES[doc.kind] ?? doc.title} v${doc.versionNo}.`,
          after: { versionNo: doc.versionNo, bodySha256: doc.bodySha256, surface: ctx.surface, acceptanceId: inserted[0].id },
        },
        tx,
      );
    }
    return written;
  }

  async sessionCreatedAt(tx: Tx, sessionId: string): Promise<Date> {
    const [row] = await tx.select({ createdAt: sessions.createdAt }).from(sessions).where(eq(sessions.id, sessionId)).limit(1);
    return row?.createdAt ?? new Date();
  }

  /** Blocking documents of a session (interceptor and Me); system scope, filtered by the user's own id. */
  async blockingForSession(actor: Pick<Actor, 'userId' | 'surface' | 'sessionId'>): Promise<TermsDocumentRow[]> {
    if (!TERMS_ENFORCED_SURFACES.has(actor.surface)) return [];
    return this.db.systemTx(async (tx) => {
      const [any] = await tx
        .select({ n: sql<number>`1` })
        .from(termsDocuments)
        .where(eq(termsDocuments.status, 'published'))
        .limit(1);
      if (!any) return [];
      const outstanding = await outstandingTerms(tx, actor.userId, actor.surface);
      if (!outstanding.length) return [];
      return blockingTerms(outstanding, actor.surface, await this.sessionCreatedAt(tx, actor.sessionId));
    });
  }
}

export function toDocument(d: TermsDocumentRow, accepted: boolean, acceptedAt: Date | null): TermsDocumentResponse {
  return {
    id: d.id,
    kind: d.kind,
    kindLabel: TERMS_KIND_TITLES[d.kind] ?? d.kind,
    audience: d.audience,
    title: d.title,
    versionNo: d.versionNo,
    body: d.body,
    bodySha256: d.bodySha256 ?? '',
    effectiveFrom: (d.effectiveFrom ?? d.publishedAt ?? d.createdAt).toISOString(),
    publishedAt: d.publishedAt ? d.publishedAt.toISOString() : null,
    accepted,
    acceptedAt: acceptedAt ? acceptedAt.toISOString() : null,
  };
}
