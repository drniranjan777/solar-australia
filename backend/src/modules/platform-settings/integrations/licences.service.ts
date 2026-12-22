import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { localIsoDate, parseIsoDate } from '../../../common/utils/dates';
import { AuditService } from '../../../core/audit/audit.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { productDataLicences } from '../../../database/schema';
import { isUuid, iso, platformTimezone, userNames } from '../shared/platform-support';
import type { LicenceVersionDto, ProductDataLicenceDto, RevokeLicenceDto, UpdateProductDataLicenceDto } from './dto/integrations.dto';
import type { ProductDataLicenceList, ProductDataLicenceView } from './dto/integrations.response';

type LicenceRow = typeof productDataLicences.$inferSelect;

/**
 * Product data source licence (BRD p17-12: "update and usage rights for the product data source are
 * obtained before real product selection is enabled"), recorded on UI-12-A Approved equipment data. A
 * pending record is edited or deleted; activation (step-up) fixes its terms; an active licence can only
 * be revoked (product_data_licences_guard). The catalogue reads the active licence before imports and
 * real product selection.
 */
@Injectable()
export class LicencesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
  ) {}

  list(): Promise<ProductDataLicenceList> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(productDataLicences).orderBy(sql`case ${productDataLicences.status} when 'active' then 0 when 'pending' then 1 else 2 end`, desc(productDataLicences.createdAt));
      return { items: await this.views(tx, rows) };
    });
  }

  create(dto: ProductDataLicenceDto, actor: Actor = RequestContext.requireActor()): Promise<ProductDataLicenceView> {
    const values = this.valuesOf(dto);
    return this.db.tx(async (tx) => {
      const id = randomUUID();
      await tx.insert(productDataLicences).values({ id, ...values, status: 'pending', recordedBy: actor.userId });
      await this.audit.record(
        {
          action: 'product_data_licence.recorded',
          entityType: 'product_data_licence',
          entityId: id,
          companyId: null,
          summary: `Recorded product data licence ${values.licenceReference} • ${values.sourceName}`,
          after: { ...values },
        },
        tx,
      );
      return this.view(tx, id);
    });
  }

  update(id: string, dto: UpdateProductDataLicenceDto): Promise<ProductDataLicenceView> {
    const values = this.valuesOf(dto);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'pending') throw new ConflictError('LICENCE_NOT_PENDING', 'The terms of an active or revoked licence are fixed. Record a new licence instead.');
      const updated = await tx
        .update(productDataLicences)
        .set({ ...values, updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(and(eq(productDataLicences.id, id), eq(productDataLicences.rowVersion, dto.rowVersion)))
        .returning({ id: productDataLicences.id });
      if (!updated.length) throw ConflictError.stale('licence');
      await this.audit.recordChange(
        { action: 'product_data_licence.updated', entityType: 'product_data_licence', entityId: id, companyId: null, summary: `Edited pending licence ${values.licenceReference}` },
        pick(row, Object.keys(values)),
        values,
        tx,
      );
      return this.view(tx, id);
    });
  }

  async activate(id: string, dto: LicenceVersionDto, actor: Actor = RequestContext.requireActor()): Promise<ProductDataLicenceView> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'pending') throw new ConflictError('LICENCE_NOT_PENDING', 'Only pending licences can be activated.');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('licence');
      const today = localIsoDate(new Date(), await platformTimezone(tx));
      if (row.expiresOn && row.expiresOn < today) throw ValidationFailedError.field('expiresOn', 'This licence has already expired.');
      const now = new Date();
      await tx
        .update(productDataLicences)
        .set({ status: 'active', activatedBy: actor.userId, activatedAt: now, updatedAt: now, rowVersion: row.rowVersion + 1 })
        .where(eq(productDataLicences.id, id));
      await this.audit.record(
        {
          action: 'product_data_licence.activated',
          entityType: 'product_data_licence',
          entityId: id,
          companyId: null,
          summary: `Activated product data licence ${row.licenceReference} (usage ${row.usageRights ? 'yes' : 'no'}, updates ${row.updateRights ? 'yes' : 'no'})`,
          before: { status: 'pending' },
          after: { status: 'active' },
        },
        tx,
      );
      return this.view(tx, id);
    });
  }

  async revoke(id: string, dto: RevokeLicenceDto, actor: Actor = RequestContext.requireActor()): Promise<ProductDataLicenceView> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'active') throw new ConflictError('LICENCE_NOT_ACTIVE', 'Only active licences can be revoked. Delete a pending licence instead.');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('licence');
      const now = new Date();
      await tx
        .update(productDataLicences)
        .set({ status: 'revoked', revokedBy: actor.userId, revokedAt: now, revokedReason: dto.reason.trim(), updatedAt: now, rowVersion: row.rowVersion + 1 })
        .where(eq(productDataLicences.id, id));
      await this.audit.record(
        {
          action: 'product_data_licence.revoked',
          entityType: 'product_data_licence',
          entityId: id,
          companyId: null,
          summary: `Revoked product data licence ${row.licenceReference}`,
          reason: dto.reason.trim(),
          before: { status: 'active' },
          after: { status: 'revoked' },
        },
        tx,
      );
      return this.view(tx, id);
    });
  }

  remove(id: string, rowVersion: number): Promise<void> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'pending') throw new ConflictError('LICENCE_NOT_PENDING', 'Active and revoked licences are kept. Revoke an active licence instead.');
      if (row.rowVersion !== rowVersion) throw ConflictError.stale('licence');
      await tx.delete(productDataLicences).where(eq(productDataLicences.id, id));
      await this.audit.record(
        {
          action: 'product_data_licence.deleted',
          entityType: 'product_data_licence',
          entityId: id,
          companyId: null,
          summary: `Deleted pending licence ${row.licenceReference}`,
          before: { licenceReference: row.licenceReference, sourceName: row.sourceName },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------- helpers

  private valuesOf(dto: ProductDataLicenceDto) {
    if (!parseIsoDate(dto.startsOn)) throw ValidationFailedError.field('startsOn', 'Enter a valid start date.');
    if (dto.expiresOn && !parseIsoDate(dto.expiresOn)) throw ValidationFailedError.field('expiresOn', 'Enter a valid end date.');
    if (dto.expiresOn && dto.expiresOn < dto.startsOn) throw ValidationFailedError.field('expiresOn', 'The end date must be on or after the start date.');
    if (!dto.usageRights && !dto.updateRights) throw ValidationFailedError.field('usageRights', 'A licence must grant usage rights, update rights or both.');
    return {
      sourceName: dto.sourceName.trim(),
      licensor: dto.licensor.trim(),
      holder: dto.holder.trim(),
      licenceReference: dto.licenceReference.trim(),
      scope: dto.scope.trim(),
      usageRights: dto.usageRights,
      updateRights: dto.updateRights,
      startsOn: dto.startsOn,
      expiresOn: dto.expiresOn || null,
      evidenceReference: dto.evidenceReference.trim(),
      notes: dto.notes?.trim() || null,
    };
  }

  private async load(tx: Tx, id: string): Promise<LicenceRow> {
    if (!isUuid(id)) throw new NotFoundError('Licence');
    const [row] = await tx.select().from(productDataLicences).where(eq(productDataLicences.id, id)).limit(1).for('update');
    if (!row) throw new NotFoundError('Licence');
    return row;
  }

  private async view(tx: Tx, id: string): Promise<ProductDataLicenceView> {
    const [row] = await tx.select().from(productDataLicences).where(eq(productDataLicences.id, id)).limit(1);
    if (!row) throw new NotFoundError('Licence');
    return (await this.views(tx, [row]))[0]!;
  }

  private async views(tx: Tx, rows: LicenceRow[]): Promise<ProductDataLicenceView[]> {
    const today = localIsoDate(new Date(), await platformTimezone(tx));
    const names = await userNames(
      tx,
      rows.flatMap((r) => [r.recordedBy, r.activatedBy]),
    );
    return rows.map((r) => ({
      id: r.id,
      sourceName: r.sourceName,
      licensor: r.licensor,
      holder: r.holder,
      licenceReference: r.licenceReference,
      scope: r.scope,
      usageRights: r.usageRights,
      updateRights: r.updateRights,
      startsOn: r.startsOn,
      expiresOn: r.expiresOn,
      evidenceReference: r.evidenceReference,
      notes: r.notes,
      status: r.status,
      inForce: r.status === 'active' && r.startsOn <= today && (!r.expiresOn || r.expiresOn >= today),
      recordedByName: names.get(r.recordedBy) ?? null,
      activatedByName: r.activatedBy ? (names.get(r.activatedBy) ?? null) : null,
      activatedAt: iso(r.activatedAt),
      revokedAt: iso(r.revokedAt),
      revokedReason: r.revokedReason,
      rowVersion: r.rowVersion,
    }));
  }
}

function pick(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}
