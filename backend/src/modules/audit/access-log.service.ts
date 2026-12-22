import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext, type Surface } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { LOCATION_DATA_KINDS, locationAccessLog, type AuditSource, type LocationDataKind, type LocationSubjectType } from '../../database/schema';

/** What one API response disclosed about locations (BRD p14 "every access to location data is recorded"). */
export interface LocationAccessInput {
  /** Record whose location was read; for a list, the type of the listed records. */
  subjectType: LocationSubjectType;
  /** The record read; omit for list responses. */
  subjectId?: string | null;
  /** Records whose location the response disclosed (default 1; must be 1 for a detail read). Zero writes nothing. */
  itemCount?: number;
  /** coordinates, map, distance. */
  dataKinds: LocationDataKind[];
  /** Why the data was read, e.g. "evidence_review", "field_navigation", "support" (≤ 120 characters). */
  purpose: string;
  jobId?: string | null;
  /** Route template, e.g. "GET /jobs/:jobId/evidence/:assetId". */
  endpoint?: string | null;
  /**
   * Tenant whose data was read. Defaults to the session company or signing link; platform readers
   * (support grants run in tenant scope already) must pass it.
   */
  companyId?: string | null;
}

const SURFACE_SOURCES: Record<Surface, AuditSource> = { platform: 'super_admin_web', company: 'company_admin_web', field: 'field_app' };

/**
 * Location access log (BRD p14, gap BRD-p14-39). Call it from every endpoint that returns coordinates,
 * a map centred on a site or a computed distance, in the same transaction that reads the data:
 *
 *   await this.accessLog.record({ subjectType: 'evidence_asset', subjectId: asset.id, jobId, dataKinds: ['coordinates', 'distance'],
 *     purpose: 'evidence_review', endpoint: 'GET /jobs/:jobId/evidence/:assetId' });
 *
 * The actor, membership, device, support grant, IP, user agent and correlation id come from the request.
 * Entries are append-only; the company sees its own in C30 and the platform sees all of them in S18.
 */
@Injectable()
export class AccessLogService {
  constructor(private readonly db: DbService) {}

  async record(input: LocationAccessInput, tx?: Tx): Promise<void> {
    const itemCount = input.itemCount ?? 1;
    if (!Number.isInteger(itemCount) || itemCount < 0) throw new Error('AccessLogService.record: itemCount must be a whole number of 0 or more');
    if (itemCount === 0) return;
    if (input.subjectId && itemCount !== 1) throw new Error('AccessLogService.record: a detail read (subjectId) discloses exactly one record');
    const kinds = [...new Set(input.dataKinds)];
    if (!kinds.length || kinds.some((k) => !(LOCATION_DATA_KINDS as readonly string[]).includes(k))) {
      throw new Error('AccessLogService.record: dataKinds must list coordinates, map and/or distance');
    }
    const purpose = input.purpose.trim().slice(0, 120);
    if (!purpose) throw new Error('AccessLogService.record: purpose is required');

    const ctx = RequestContext.current();
    const actor = ctx?.actor;
    const signing = ctx?.signing;
    const companyId = input.companyId ?? actor?.companyId ?? signing?.companyId ?? null;
    if (!companyId) throw new Error('AccessLogService.record: the company whose location data was read is required');

    const actorType = actor?.supportGrantId ? 'support' : actor ? 'user' : signing ? 'signer' : 'system';
    const source: AuditSource = actor ? SURFACE_SOURCES[actor.surface] : signing ? 'signing_page' : 'worker';
    const row: typeof locationAccessLog.$inferInsert = {
      id: randomUUID(),
      companyId,
      actorType,
      userId: actor?.userId ?? null,
      // A platform reader's membership is not a membership of this company.
      membershipId: actor?.companyId === companyId ? (actor.membershipId ?? null) : null,
      deviceId: actor?.companyId === companyId ? (actor.deviceId ?? null) : null,
      supportGrantId: actor?.supportGrantId ?? null,
      jobId: input.jobId ?? signing?.jobId ?? null,
      subjectType: input.subjectType,
      subjectId: input.subjectId ?? null,
      itemCount,
      dataKinds: kinds,
      purpose,
      source,
      endpoint: input.endpoint ? input.endpoint.slice(0, 200) : null,
      correlationId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ? ctx.userAgent.slice(0, 500) : null,
    };
    // No RETURNING: the row may not be readable in the writer's scope.
    const target = tx ?? this.db.currentTx();
    if (target) await target.insert(locationAccessLog).values(row);
    else await this.db.tx((t) => t.insert(locationAccessLog).values(row));
  }
}
