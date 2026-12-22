/*
 * Read-only catalogue for companies (UI-CA-05, C05 job wizard). Companies see published products only
 * (row-level security hides drafts). Statuses and selectability are evaluated on a date (validOn, the
 * installation date in the wizard). Real products need an active product data licence with usage rights
 * before they can be selected (BRD-p17-12); demo-only data stays selectable for demonstration.
 */
import { Injectable } from '@nestjs/common';
import { and, asc, eq, gte, ilike, inArray, lte, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { formatAuDate } from '../../common/utils/dates';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { jobEquipment, modelRequests, productVersions, products } from '../../database/schema';
import { activeLicence, readCatalogueSettings } from './catalogue-settings';
import { addIsoDays, daysBetween, displayStatusSql } from './catalogue-status';
import { ratioToPercent } from './catalogue.constants';
import { type CompanyListingStatus, type CompanyProductQueryDto, DEFAULT_COMPANY_STATUSES } from './dto/company-catalogue.dto';
import type { CompanyCatalogueCounts, CompanyProductDetail, CompanyProductItem, CompanyProductPage, ProductSelectability } from './dto/company-catalogue.response';
import type { ManufacturerList } from './dto/product.response';

type ProductRow = typeof products.$inferSelect;
type VersionRow = typeof productVersions.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Company listing state: unverified is shown as pending verification. */
export function companyStatusOf(display: string): CompanyListingStatus {
  return display === 'unverified' ? 'pending_verification' : (display as CompanyListingStatus);
}

/** Whether a job may select the product on `on` (C05). */
export function selectabilityOf(
  p: Pick<ProductRow, 'status' | 'verificationStatus' | 'approvedOn' | 'expiresOn'>,
  source: string | null,
  on: string,
  expiringDays: number,
  usageLicensed: boolean,
): ProductSelectability {
  if (p.status === 'retired') return { selectable: false, state: 'retired', reason: 'This model is retired and cannot be added to jobs.' };
  if (p.expiresOn && p.expiresOn < on) return { selectable: false, state: 'expired', reason: `The listing expired on ${formatAuDate(p.expiresOn)}.` };
  if (p.approvedOn && p.approvedOn > on) return { selectable: false, state: 'not_yet_approved', reason: `The listing starts on ${formatAuDate(p.approvedOn)}.` };
  if (source !== 'demo_only' && !usageLicensed) {
    return { selectable: false, state: 'licence_required', reason: 'Real product selection opens once the platform’s product data licence is active.' };
  }
  if (p.verificationStatus !== 'verified') {
    return { selectable: true, state: 'pending_verification', reason: 'The listing is pending verification by the platform team.' };
  }
  if (p.expiresOn && daysBetween(on, p.expiresOn) <= expiringDays) {
    return { selectable: true, state: 'expiring', reason: `The listing expires on ${formatAuDate(p.expiresOn)}.` };
  }
  return { selectable: true, state: 'selectable', reason: null };
}

@Injectable()
export class CompanyCatalogueService {
  constructor(private readonly db: DbService) {}

  private conditions(query: CompanyProductQueryDto, validOn: string, expiringDays: number, withCategory: boolean): SQL[] {
    const out: SQL[] = [sql`${products.status} <> 'draft'`];
    if (withCategory && query.category) out.push(eq(products.category, query.category));
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      out.push(or(ilike(products.manufacturer, p), ilike(products.brand, p), ilike(products.model, p), ilike(products.series, p))!);
    }
    if (query.manufacturer?.length) out.push(inArray(sql`lower(${products.manufacturer})`, query.manufacturer.map((m) => m.trim().toLowerCase())));
    const statuses = query.listingStatus?.length ? query.listingStatus : DEFAULT_COMPANY_STATUSES;
    const display = statuses.flatMap((s) => (s === 'pending_verification' ? ['pending_verification', 'unverified'] : [s]));
    out.push(inArray(displayStatusSql(validOn, expiringDays), display));
    switch (query.expiry) {
      case 'expired':
        out.push(lt(products.expiresOn, validOn));
        break;
      case 'within_30':
      case 'within_90':
        out.push(gte(products.expiresOn, validOn), lte(products.expiresOn, addIsoDays(validOn, query.expiry === 'within_30' ? 30 : 90)));
        break;
      case 'custom':
        if (!query.expiryFrom && !query.expiryTo) throw ValidationFailedError.field('expiryTo', 'Choose a date.');
        if (query.expiryFrom) out.push(gte(products.expiresOn, query.expiryFrom));
        if (query.expiryTo) out.push(lte(products.expiresOn, query.expiryTo));
        break;
      default:
        break;
    }
    return out;
  }

  async list(query: CompanyProductQueryDto): Promise<CompanyProductPage> {
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const validOn = query.validOn ?? settings.today;
      const where = and(...this.conditions(query, validOn, settings.expiringDays, true));
      const { limit, offset } = offsetOf(query);
      const order = orderByFrom(
        query.sort,
        { manufacturer: sql`lower(${products.manufacturer})`, model: sql`lower(${products.model})`, expiresOn: products.expiresOn, approvedOn: products.approvedOn },
        asc(sql`lower(${products.manufacturer})`),
      );
      const rows = await tx
        .select({ p: products, v: productVersions, display: displayStatusSql(validOn, settings.expiringDays) })
        .from(products)
        .innerJoin(productVersions, eq(productVersions.id, products.currentVersionId))
        .where(where)
        .orderBy(order, asc(sql`lower(${products.model})`), asc(products.variant), asc(products.id))
        .limit(limit)
        .offset(offset);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(products).where(where);
      const licensed = !!(await activeLicence(tx, settings.today, 'usage'));
      const items = rows.map(({ p, v, display }) => this.toItem(p, v, display, validOn, settings.expiringDays, licensed));
      return { ...paged(items, Number(total), query), validOn };
    });
  }

  async counts(actor: Actor, query: CompanyProductQueryDto): Promise<CompanyCatalogueCounts> {
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const validOn = query.validOn ?? settings.today;
      const where = and(...this.conditions(query, validOn, settings.expiringDays, false));
      const rows = await tx.select({ category: products.category, n: sql<number>`count(*)::int` }).from(products).where(where).groupBy(products.category);
      const out = { all: 0, panel: 0, inverter: 0, battery: 0 };
      for (const r of rows) {
        out[r.category] = Number(r.n);
        out.all += Number(r.n);
      }
      const [{ requests }] = await tx.select({ requests: sql<number>`count(*)::int` }).from(modelRequests).where(eq(modelRequests.companyId, actor.companyId!));
      const licensed = !!(await activeLicence(tx, settings.today, 'usage'));
      return { ...out, requests: Number(requests), selectionEnabled: licensed };
    });
  }

  async manufacturers(): Promise<ManufacturerList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select({ name: sql<string>`min(${products.manufacturer})`, n: sql<number>`count(*)::int` })
        .from(products)
        .where(sql`${products.status} <> 'draft'`)
        .groupBy(sql`lower(${products.manufacturer})`)
        .orderBy(sql`lower(${products.manufacturer})`);
      return { items: rows.map((r) => ({ name: r.name, productCount: Number(r.n) })) };
    });
  }

  async detail(actor: Actor, productId: string, validOnInput?: string): Promise<CompanyProductDetail> {
    if (!UUID.test(productId)) throw new NotFoundError('Product', 'We can’t find this product.');
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const validOn = validOnInput ?? settings.today;
      const [row] = await tx
        .select({ p: products, v: productVersions, display: displayStatusSql(validOn, settings.expiringDays) })
        .from(products)
        .innerJoin(productVersions, eq(productVersions.id, products.currentVersionId))
        .where(and(eq(products.id, productId), sql`${products.status} <> 'draft'`))
        .limit(1);
      if (!row) throw new NotFoundError('Product', 'We can’t find this product.');
      const licensed = !!(await activeLicence(tx, settings.today, 'usage'));
      const used = await this.usedOnCompanyJobs(tx, actor.companyId!, productId);
      const { v, p } = row;
      return {
        ...this.toItem(p, v, row.display, validOn, settings.expiringDays, licensed),
        source: v.source,
        mpptCount: v.mpptCount,
        permittedDcLoadingPct: p.verificationStatus === 'verified' ? ratioToPercent(v.maxDcLoadingRatio) : null,
        moduleCount: v.moduleCount,
        supportedConfiguration: v.supportedConfiguration,
        serialUnit: v.serialUnit,
        serialExample: v.serialExample,
        lastVerifiedOn: p.lastVerifiedOn,
        usedOnCompanyJobs: used,
        validOn,
      };
    });
  }

  private async usedOnCompanyJobs(tx: Tx, companyId: string, productId: string): Promise<number> {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(distinct ${jobEquipment.jobId})::int` })
      .from(jobEquipment)
      .where(and(eq(jobEquipment.productId, productId), eq(jobEquipment.companyId, companyId)));
    return Number(n);
  }

  private toItem(p: ProductRow, v: VersionRow, display: string, validOn: string, expiringDays: number, licensed: boolean): CompanyProductItem {
    return {
      id: p.id,
      category: p.category,
      manufacturer: p.manufacturer,
      brand: p.brand,
      series: p.series,
      model: p.model,
      variant: p.variant,
      listingId: p.listingId,
      panelW: v.panelW,
      nominalAcKw: v.nominalAcKw,
      nominalKwh: v.nominalKwh,
      usableKwh: v.usableKwh,
      approvedOn: p.approvedOn,
      expiresOn: p.expiresOn,
      status: companyStatusOf(display),
      revisionNo: p.currentVersionNo,
      revisionId: v.id,
      selectability: selectabilityOf(p, v.source, validOn, expiringDays, licensed),
    };
  }
}
