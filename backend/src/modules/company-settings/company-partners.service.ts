import { Injectable } from '@nestjs/common';
import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { formatAbn, normaliseAuPhone } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { companyPartners, jobs } from '../../database/schema';
import { PARTNER_KIND_LABELS } from './company-settings.constants';
import type { CreatePartnerDto, PartnerListQueryDto, UpdatePartnerDto } from './dto/company-settings.dto';
import type { CompanyPartnerItem, CompanyPartnerList } from './dto/company-settings.response';

type PartnerRow = typeof companyPartners.$inferSelect;
type TenantActor = Actor & { companyId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authorised partners and retailers (BRD-p18-06; C03 selects, C28 defaults). Companies create,
 * rename and deactivate their own entries; inactive entries stay on existing jobs but cannot be newly
 * selected. Names are unique per company and kind, ignoring case.
 */
@Injectable()
export class CompanyPartnersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private actor(): TenantActor {
    const actor = RequestContext.requireActor();
    if (!actor.companyId) throw new NotFoundError('Partner');
    return actor as TenantActor;
  }

  async list(query: PartnerListQueryDto): Promise<CompanyPartnerList> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      const where: SQL[] = [eq(companyPartners.companyId, actor.companyId)];
      if (query.kind) where.push(eq(companyPartners.kind, query.kind));
      if (query.status && query.status !== 'all') where.push(eq(companyPartners.status, query.status));
      const rows = await tx
        .select()
        .from(companyPartners)
        .where(and(...where))
        .orderBy(asc(companyPartners.kind), sql`${companyPartners.status} = 'inactive'`, asc(sql`lower(${companyPartners.name})`));
      const counts = await this.jobCounts(tx, actor.companyId);
      return { items: rows.map((r) => this.toItem(r, counts.get(r.id) ?? 0)) };
    });
  }

  async create(dto: CreatePartnerDto): Promise<CompanyPartnerItem> {
    const actor = this.actor();
    const phone = this.phone(dto.contactPhone, 'contactPhone');
    try {
      return await this.db.tx(async (tx) => {
        await this.assertNameFree(tx, actor.companyId, dto.kind, dto.name);
        if (dto.isDefault) {
          await tx
            .update(companyPartners)
            .set({ isDefault: false, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${companyPartners.rowVersion} + 1` })
            .where(and(eq(companyPartners.companyId, actor.companyId), eq(companyPartners.kind, dto.kind), eq(companyPartners.isDefault, true)));
        }
        const [row] = await tx
          .insert(companyPartners)
          .values({
            companyId: actor.companyId,
            kind: dto.kind,
            name: dto.name,
            abn: dto.abn ?? null,
            contactEmail: dto.contactEmail ?? null,
            contactPhone: phone ?? null,
            isDefault: dto.isDefault === true,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        await this.audit.record(
          {
            action: 'company.partner_created',
            entityType: 'company_partner',
            entityId: row.id,
            module: 'settings',
            summary: `Added the ${PARTNER_KIND_LABELS[dto.kind].toLowerCase()} ${dto.name}${row.isDefault ? ' as the default' : ''}`,
            after: { kind: row.kind, name: row.name, abn: row.abn, contactEmail: row.contactEmail, contactPhone: row.contactPhone, isDefault: row.isDefault },
          },
          tx,
        );
        return this.toItem(row, 0);
      });
    } catch (err) {
      throw nameConflict(err) ?? err;
    }
  }

  async update(partnerId: string, dto: UpdatePartnerDto): Promise<CompanyPartnerItem> {
    const actor = this.actor();
    if (!UUID.test(partnerId)) throw new NotFoundError('Partner', 'We can’t find this partner or retailer.');
    const phone = this.phone(dto.contactPhone, 'contactPhone');
    try {
      return await this.db.tx(async (tx) => {
        const [before] = await tx
          .select()
          .from(companyPartners)
          .where(and(eq(companyPartners.id, partnerId), eq(companyPartners.companyId, actor.companyId)))
          .limit(1);
        if (!before) throw new NotFoundError('Partner', 'We can’t find this partner or retailer.');
        if (before.rowVersion !== dto.rowVersion) throw ConflictError.stale('partner');
        const status = dto.status ?? before.status;
        let isDefault = dto.isDefault ?? before.isDefault;
        if (status === 'inactive') {
          if (dto.isDefault === true) throw ValidationFailedError.field('isDefault', 'Inactive entries cannot be the default.');
          isDefault = false;
        }
        if (dto.name !== undefined && dto.name.toLowerCase() !== before.name.toLowerCase()) await this.assertNameFree(tx, actor.companyId, before.kind, dto.name, before.id);
        if (isDefault && !before.isDefault) {
          await tx
            .update(companyPartners)
            .set({ isDefault: false, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${companyPartners.rowVersion} + 1` })
            .where(and(eq(companyPartners.companyId, actor.companyId), eq(companyPartners.kind, before.kind), eq(companyPartners.isDefault, true)));
        }
        const now = new Date();
        const patch: Partial<typeof companyPartners.$inferInsert> = {
          status,
          isDefault,
          deactivatedAt: status === 'inactive' ? (before.status === 'inactive' ? before.deactivatedAt : now) : null,
          deactivatedBy: status === 'inactive' ? (before.status === 'inactive' ? before.deactivatedBy : actor.userId) : null,
        };
        if (dto.name !== undefined) patch.name = dto.name;
        if (dto.abn !== undefined) patch.abn = dto.abn;
        if (dto.contactEmail !== undefined) patch.contactEmail = dto.contactEmail;
        if (phone !== undefined) patch.contactPhone = phone;
        const [row] = await tx
          .update(companyPartners)
          .set({ ...patch, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${companyPartners.rowVersion} + 1` })
          .where(and(eq(companyPartners.id, partnerId), eq(companyPartners.companyId, actor.companyId), eq(companyPartners.rowVersion, dto.rowVersion)))
          .returning();
        assertUpdated(row ? [row] : []);
        const action =
          before.status === 'active' && row.status === 'inactive'
            ? 'company.partner_deactivated'
            : before.status === 'inactive' && row.status === 'active'
              ? 'company.partner_reactivated'
              : 'company.partner_updated';
        const verb = action === 'company.partner_deactivated' ? 'Deactivated' : action === 'company.partner_reactivated' ? 'Reactivated' : 'Updated';
        const pick = (p: PartnerRow) => ({ name: p.name, abn: p.abn, contactEmail: p.contactEmail, contactPhone: p.contactPhone, status: p.status, isDefault: p.isDefault });
        await this.audit.recordChange(
          {
            action,
            entityType: 'company_partner',
            entityId: row.id,
            module: 'settings',
            summary: `${verb} the ${PARTNER_KIND_LABELS[row.kind].toLowerCase()} ${row.name}`,
          },
          pick(before),
          pick(row),
          tx,
        );
        const counts = await this.jobCounts(tx, actor.companyId, row.id);
        return this.toItem(row, counts.get(row.id) ?? 0);
      });
    } catch (err) {
      throw nameConflict(err) ?? err;
    }
  }

  private phone(value: string | null | undefined, field: string): string | null | undefined {
    if (value === undefined || value === null) return value;
    const normalised = normaliseAuPhone(value);
    if (!normalised) throw ValidationFailedError.field(field, 'Enter an Australian phone number.');
    return normalised;
  }

  private async assertNameFree(tx: Tx, companyId: string, kind: string, name: string, exceptId?: string): Promise<void> {
    const [clash] = await tx
      .select({ id: companyPartners.id })
      .from(companyPartners)
      .where(and(eq(companyPartners.companyId, companyId), eq(companyPartners.kind, kind as PartnerRow['kind']), sql`lower(${companyPartners.name}) = lower(${name})`))
      .limit(1);
    if (clash && clash.id !== exceptId) {
      throw new ConflictError('NAME_IN_USE', `A ${kind === 'retailer' ? 'retailer' : 'partner'} with this name already exists.`, { field: 'name', partnerId: clash.id });
    }
  }

  private async jobCounts(tx: Tx, companyId: string, partnerId?: string): Promise<Map<string, number>> {
    const rows = await tx
      .select({ id: companyPartners.id, n: sql<number>`count(${jobs.id})::int` })
      .from(companyPartners)
      .innerJoin(jobs, and(eq(jobs.companyId, companyPartners.companyId), or(eq(jobs.partnerId, companyPartners.id), eq(jobs.retailerId, companyPartners.id))))
      .where(partnerId ? and(eq(companyPartners.companyId, companyId), eq(companyPartners.id, partnerId)) : eq(companyPartners.companyId, companyId))
      .groupBy(companyPartners.id);
    return new Map(rows.map((r) => [r.id, Number(r.n)]));
  }

  private toItem(r: PartnerRow, jobCount: number): CompanyPartnerItem {
    return {
      id: r.id,
      kind: r.kind,
      kindLabel: PARTNER_KIND_LABELS[r.kind] ?? r.kind,
      name: r.name,
      abn: r.abn ? formatAbn(r.abn) : null,
      contactEmail: r.contactEmail ?? null,
      contactPhone: r.contactPhone ?? null,
      status: r.status,
      isDefault: r.isDefault,
      jobCount,
      deactivatedAt: r.deactivatedAt ? r.deactivatedAt.toISOString() : null,
      updatedAt: r.updatedAt.toISOString(),
      rowVersion: r.rowVersion,
    };
  }
}

function nameConflict(err: unknown): ConflictError | null {
  const pg = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  if ((pg?.cause?.code ?? pg?.code) === '23505' && (pg?.cause?.constraint ?? pg?.constraint) === 'company_partners_name_uq') {
    return new ConflictError('NAME_IN_USE', 'An entry with this name already exists.', { field: 'name' });
  }
  return null;
}
