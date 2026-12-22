import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { hashPassword, verifyPassword } from '../../common/utils/crypto';
import { normaliseAuMobile, normaliseAuPhone } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, companySignups, planVersions, plans, termsAcceptances, termsDocuments, users, websiteEnquiries, type TermsDocumentKind } from '../../database/schema';
import { AuthError, AuthErrors } from '../auth/auth.errors';
import { AuthSettingsService } from '../auth/auth-settings.service';
import { config } from '../../config/env';
import { addHours, hashToken, portalUrl, prefixedToken } from '../auth/auth.util';
import { assertPasswordPolicy } from '../auth/password-policy';
import { ThrottleService } from '../auth/throttle.service';
import { CompanyLifecycleService } from '../platform-companies/company-lifecycle.service';
import { readSetting } from '../plans/plan-settings';
import { AbnLookupService } from './abn-lookup.service';
import { parseBusinessAddress } from './business-address';
import type { ConfirmSignupDto, CreateEnquiryDto, CreateSignupDto, ListEnquiriesQueryDto, UpdateEnquiryDto } from './dto/website.dto';
import type {
  AbnLookupResponse,
  CompanySignupPage,
  LegalDocumentResponse,
  SignupConfirmedResponse,
  SignupReceivedResponse,
  WebsiteConfigResponse,
  WebsiteEnquiryPage,
  WebsiteEnquiryResponse,
} from './dto/website.response';
import type { PageQueryDto } from '../../common/http/pagination';

const like = (q: string) => `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const signupLinkInvalid = () => new AuthError(HttpStatus.GONE, 'SIGNUP_LINK_INVALID', 'This link has expired or was already used. Sign in, or create your account again.');

/** Documents a company user must accept, most specific audience first. */
const LEGAL_AUDIENCES = ['company_users', 'all'] as const;

/**
 * Public website: sign-up with email confirmation, ABN lookup, demo and contact requests, and the platform
 * lists behind them. Public calls run in system scope with a per-address limit; no answer says whether an
 * email address already has an account.
 */
@Injectable()
export class WebsiteService {
  constructor(
    private readonly db: DbService,
    private readonly settings: AuthSettingsService,
    private readonly throttle: ThrottleService,
    private readonly notifier: NotifierService,
    private readonly audit: AuditService,
    private readonly abn: AbnLookupService,
    private readonly lifecycle: CompanyLifecycleService,
  ) {}

  private async limitForms(): Promise<void> {
    const limit = await this.db.systemTx((tx) => readSetting<number>(tx, 'website.formsPerHour'));
    const hit = await this.throttle.hit('website_form', [RequestContext.current()?.ip ?? 'unknown'], { limit, windowSeconds: 3600 });
    if (!hit.allowed) throw AuthErrors.tooManyRequests(hit.retryAfterSeconds);
  }

  // ------------------------------------------------------------------ public reads
  async config(): Promise<WebsiteConfigResponse> {
    const security = await this.settings.load();
    return this.db.systemTx(async (tx) => {
      const showPlans = await readSetting<boolean>(tx, 'website.showPlans');
      return {
        signupEnabled: await readSetting<boolean>(tx, 'website.signupEnabled'),
        abnLookup: this.abn.configured,
        supportEmail: (await readSetting<string>(tx, 'platform.supportEmail')) || null,
        companyAppUrl: portalUrl('company-admin'),
        websiteUrl: config().WEBSITE_URL.replace(/\/+$/, ''),
        passwordMinLength: security.passwordMinLength,
        passwordResetLinkMinutes: security.passwordResetLinkMinutes,
        signInLinkMinutes: security.signInLinkMinutes,
        signupLinkHours: await readSetting<number>(tx, 'website.signupLinkHours'),
        plans: showPlans
          ? await tx
              .select({
                name: planVersions.name,
                billingCycle: planVersions.billingCycle,
                priceCents: planVersions.priceCents,
                userLimit: planVersions.userLimit,
                includedUnits: planVersions.includedUnits,
                pvRateCents: planVersions.pvRateCents,
                batteryRateCents: planVersions.batteryRateCents,
              })
              .from(planVersions)
              .innerJoin(plans, eq(plans.id, planVersions.planId))
              .where(eq(planVersions.status, 'active'))
              .orderBy(asc(planVersions.priceCents), asc(planVersions.name))
          : null,
      };
    });
  }

  async lookupAbn(abn: string): Promise<AbnLookupResponse> {
    await this.limitForms();
    return this.abn.lookup(abn);
  }

  /** The published terms or privacy notice that applies to company users. */
  async legal(kind: TermsDocumentKind): Promise<LegalDocumentResponse> {
    const doc = await this.db.systemTx((tx) => this.publishedTerms(tx, kind));
    if (!doc) throw new NotFoundError('Document', 'This document has not been published yet.');
    return { kind: doc.kind, title: doc.title, body: doc.body, versionNo: doc.versionNo, effectiveFrom: doc.effectiveFrom?.toISOString() ?? null };
  }

  private async publishedTerms(tx: Tx, kind: TermsDocumentKind) {
    const rows = await tx
      .select()
      .from(termsDocuments)
      .where(and(eq(termsDocuments.kind, kind), eq(termsDocuments.status, 'published'), inArray(termsDocuments.audience, [...LEGAL_AUDIENCES])));
    return rows.find((r) => r.audience === 'company_users') ?? rows[0] ?? null;
  }

  // ------------------------------------------------------------------ sign-up
  async signUp(dto: CreateSignupDto): Promise<SignupReceivedResponse> {
    await this.limitForms();
    const security = await this.settings.load();
    const address = parseBusinessAddress(dto.businessAddress);
    if (!address) throw ValidationFailedError.field('businessAddress', 'Include the suburb, state and postcode, like 12 Smith St, Richmond VIC 3121.');
    assertPasswordPolicy(dto.password, 'password', { email: dto.email, minLength: security.passwordMinLength });

    const register = await this.abn.lookup(dto.abn);
    if (register.status === 'cancelled') throw ValidationFailedError.field('abn', 'This ABN is cancelled. Use an active ABN.');
    if (register.status === 'not_found') throw ValidationFailedError.field('abn', 'We can’t find this ABN in the Australian Business Register.');
    const verified = register.status === 'active';
    const legalName = (verified && register.legalName) || dto.legalName;
    const tradingName = dto.tradingName || legalName;
    const passwordHash = await hashPassword(dto.password);

    return this.db.systemTx(async (tx) => {
      if (!(await readSetting<boolean>(tx, 'website.signupEnabled'))) {
        throw new BusinessRuleError('SIGNUP_CLOSED', 'New company accounts are not open right now. Book a demo and we’ll set one up with you.');
      }
      await this.assertCompanyIsNew(tx, dto.abn, tradingName);
      const linkHours = await readSetting<number>(tx, 'website.signupLinkHours');
      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, dto.email)).limit(1);
      if (existing) {
        // Same answer as a new address; only the owner of the mailbox learns that an account exists.
        await this.notifier.message(
          {
            channel: 'email',
            to: { email: dto.email, name: dto.firstName },
            templateKey: 'website.signup_existing',
            variables: { firstName: dto.firstName, signInUrl: `${portalUrl('website')}/sign-in` },
          },
          tx,
        );
        return { email: dto.email, linkHours };
      }
      const terms = [await this.publishedTerms(tx, 'terms_of_use'), await this.publishedTerms(tx, 'privacy_notice')].filter((d) => d !== null);
      const id = randomUUID();
      const token = prefixedToken('su');
      await tx.insert(companySignups).values({
        id,
        tokenHash: hashToken(token),
        expiresAt: addHours(new Date(), linkHours),
        legalName,
        tradingName,
        abn: dto.abn,
        abnVerified: verified,
        ...address,
        businessType: dto.businessType,
        jobsPerMonth: dto.jobsPerMonth,
        installs: dto.installs,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        mobile: normaliseAuMobile(dto.mobile)!,
        role: dto.role,
        passwordHash,
        acceptedTerms: terms.map((d) => ({ documentId: d.id, bodySha256: d.bodySha256! })),
        ip: RequestContext.current()?.ip ?? null,
      });
      await this.notifier.message(
        {
          channel: 'email',
          to: { email: dto.email, name: `${dto.firstName} ${dto.lastName}` },
          templateKey: 'website.signup_confirm',
          variables: {
            firstName: dto.firstName,
            companyName: tradingName,
            confirmUrl: `${portalUrl('website')}/sign-up/confirm?token=${encodeURIComponent(token)}`,
            expiresInHours: linkHours,
          },
          relatedEntityType: 'company_signup',
          relatedEntityId: id,
        },
        tx,
      );
      return { email: dto.email, linkHours };
    });
  }

  /** The register message without naming the company that holds the ABN or name. */
  private async assertCompanyIsNew(tx: Tx, abn: string, tradingName: string): Promise<void> {
    try {
      await this.lifecycle.assertUniqueIdentity(tx, { abn, tradingName });
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      if (err.code === 'ABN_IN_USE') {
        throw new ConflictError('ABN_IN_USE', 'A company with this ABN already has an account. Ask your administrator to invite you, or contact support.', { field: 'abn' });
      }
      throw new ConflictError('TRADING_NAME_IN_USE', 'Another company already uses this trading name.', { field: 'tradingName' });
    }
  }

  /**
   * Turns the account on: the emailed link proves the address, the password proves it is the person who filled in
   * the form (so nobody can prepare an account on someone else's address). Creates the company, its first
   * administrator and the terms acceptances. The company has no plan until a Super Admin assigns one.
   */
  async confirm(dto: ConfirmSignupDto): Promise<SignupConfirmedResponse> {
    await this.limitForms();
    const security = await this.settings.load();
    const tokenHash = hashToken(dto.token);
    const [pending] = await this.db.systemTx((tx) => tx.select().from(companySignups).where(eq(companySignups.tokenHash, tokenHash)).limit(1));
    if (!pending || pending.confirmedAt || !pending.passwordHash || pending.expiresAt <= new Date()) throw signupLinkInvalid();
    const lockedFor = await this.throttle.lockedFor('password_check', ['signup', pending.id]);
    if (lockedFor > 0) throw AuthErrors.tooManyRequests(lockedFor);
    if (!(await verifyPassword(dto.password, pending.passwordHash))) {
      await this.throttle.hit('password_check', ['signup', pending.id], {
        limit: security.lockoutAttempts,
        windowSeconds: security.lockoutMinutes * 60,
        lockSeconds: security.lockoutMinutes * 60,
      });
      throw ValidationFailedError.field('password', 'That isn’t the password you chose when you signed up.');
    }

    return this.db.systemTx(async (tx) => {
      const [signup] = await tx.select().from(companySignups).where(eq(companySignups.id, pending.id)).for('update').limit(1);
      if (!signup || signup.confirmedAt) throw signupLinkInvalid();
      await this.assertCompanyIsNew(tx, signup.abn, signup.tradingName);
      const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, signup.email)).limit(1);
      if (taken) throw signupLinkInvalid();
      const created = await this.lifecycle.createFromSignup(tx, { ...signup, passwordHash: signup.passwordHash! });
      const now = new Date();
      await tx
        .update(companySignups)
        .set({ confirmedAt: now, createdCompanyId: created.companyId, passwordHash: null, updatedAt: now })
        .where(eq(companySignups.id, signup.id));

      const ctx = RequestContext.current();
      for (const accepted of signup.acceptedTerms) {
        // A version replaced since the form was sent is accepted again at the first sign-in instead.
        const [doc] = await tx.select().from(termsDocuments).where(eq(termsDocuments.id, accepted.documentId)).limit(1);
        if (doc?.status !== 'published' || doc.bodySha256 !== accepted.bodySha256) continue;
        await tx.insert(termsAcceptances).values({
          termsDocumentId: doc.id,
          userId: created.userId,
          companyId: created.companyId,
          membershipId: created.membershipId,
          surface: 'company',
          bodySha256: accepted.bodySha256,
          ip: ctx?.ip ?? null,
          userAgent: ctx?.userAgent ? ctx.userAgent.slice(0, 500) : null,
        });
      }
      await this.notifyPlatform(tx, 'platform.companies.manage', {
        type: 'companies.signed_up',
        title: 'New company signed up',
        body: `${created.code} ${signup.tradingName} has no plan yet. Assign one so it can export claims.`,
        link: `/companies/${created.companyId}`,
        entityType: 'company',
        entityId: created.companyId,
        dedupeKey: `company_signup:${signup.id}`,
      });
      return { email: signup.email, tradingName: signup.tradingName };
    });
  }

  // ------------------------------------------------------------------ demo and contact requests
  async createEnquiry(dto: CreateEnquiryDto): Promise<void> {
    await this.limitForms();
    if (dto.kind === 'contact' && !dto.message) throw ValidationFailedError.field('message', 'Tell us how we can help.');
    if (dto.kind === 'demo' && !dto.phone) throw ValidationFailedError.field('phone', 'Enter your mobile number.');
    await this.db.systemTx(async (tx) => {
      const id = randomUUID();
      const phone = dto.phone ? normaliseAuPhone(dto.phone) : null;
      await tx.insert(websiteEnquiries).values({ id, kind: dto.kind, fullName: dto.fullName, email: dto.email, phone, message: dto.message ?? null });
      const title = dto.kind === 'demo' ? 'Demo requested on the website' : 'Message from the website';
      await this.notifyPlatform(tx, 'platform.companies.read', {
        type: 'website.enquiry',
        title,
        body: dto.fullName,
        link: '/website',
        entityType: 'website_enquiry',
        entityId: id,
        dedupeKey: `website_enquiry:${id}`,
      });
      const supportEmail = await readSetting<string>(tx, 'platform.supportEmail');
      if (supportEmail) {
        await this.notifier.message(
          {
            channel: 'email',
            to: { email: supportEmail },
            templateKey: 'website.enquiry_received',
            variables: { enquiryType: dto.kind === 'demo' ? 'Demo request' : 'Message', adminUrl: `${portalUrl('super-admin')}/website` },
            relatedEntityType: 'website_enquiry',
            relatedEntityId: id,
          },
          tx,
        );
      }
    });
  }

  private async notifyPlatform(
    tx: Tx,
    permission: string,
    input: { type: string; title: string; body: string; link: string; entityType: string; entityId: string; dedupeKey: string },
  ): Promise<void> {
    const recipients = rowsOf<{ user_id: string }>(
      await tx.execute(sql`
        select distinct pm.user_id
        from platform_memberships pm
        join role_permissions rp on rp.role_id = pm.role_id
        join users u on u.id = pm.user_id
        where pm.status = 'active' and u.status = 'active' and rp.permission = ${permission}`),
    );
    if (!recipients.length) return;
    await this.notifier.notify({ ...input, userIds: recipients.map((r) => r.user_id), companyId: null, category: 'companies', severity: 'info' }, tx);
  }

  // ------------------------------------------------------------------ platform lists
  async listEnquiries(query: ListEnquiriesQueryDto): Promise<WebsiteEnquiryPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const where: SQL | undefined = and(
      query.status ? eq(websiteEnquiries.status, query.status) : undefined,
      query.kind ? eq(websiteEnquiries.kind, query.kind) : undefined,
      query.q ? or(ilike(websiteEnquiries.fullName, like(query.q)), ilike(websiteEnquiries.email, like(query.q))) : undefined,
    );
    return this.db.tx(async (tx) => {
      const [{ total }] = await tx.select({ total: count() }).from(websiteEnquiries).where(where);
      const rows = await tx
        .select({ e: websiteEnquiries, firstName: users.firstName, lastName: users.lastName })
        .from(websiteEnquiries)
        .leftJoin(users, eq(users.id, websiteEnquiries.handledBy))
        .where(where)
        .orderBy(desc(websiteEnquiries.createdAt), desc(websiteEnquiries.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: rows.map((r) => this.toEnquiry(r.e, r.firstName ? `${r.firstName} ${r.lastName ?? ''}`.trim() : null)), page, pageSize, total };
    });
  }

  async updateEnquiry(id: string, dto: UpdateEnquiryDto): Promise<WebsiteEnquiryResponse> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const [before] = await tx.select().from(websiteEnquiries).where(eq(websiteEnquiries.id, id)).limit(1);
      if (!before) throw new NotFoundError('Request');
      const handled = dto.status === 'handled';
      const [after] = await tx
        .update(websiteEnquiries)
        .set({
          status: dto.status,
          handledAt: handled ? new Date() : null,
          handledBy: handled ? actor.userId : null,
          note: dto.note ?? null,
          rowVersion: dto.rowVersion + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(websiteEnquiries.id, id), eq(websiteEnquiries.rowVersion, dto.rowVersion)))
        .returning();
      if (!after) throw ConflictError.stale('request');
      await this.audit.record(
        {
          action: 'website.enquiry_updated',
          entityType: 'website_enquiry',
          entityId: id,
          summary: handled ? 'Marked a website request as handled' : 'Reopened a website request',
          before: { status: before.status },
          after: { status: after.status },
        },
        tx,
      );
      const [me] = await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, actor.userId)).limit(1);
      return this.toEnquiry(after, handled && me ? `${me.firstName} ${me.lastName}`.trim() : null);
    });
  }

  private toEnquiry(e: typeof websiteEnquiries.$inferSelect, handledByName: string | null): WebsiteEnquiryResponse {
    return {
      id: e.id,
      kind: e.kind,
      fullName: e.fullName,
      email: e.email,
      phone: e.phone,
      message: e.message,
      status: e.status,
      handledAt: e.handledAt?.toISOString() ?? null,
      handledByName,
      note: e.note,
      createdAt: e.createdAt.toISOString(),
      rowVersion: e.rowVersion,
    };
  }

  async listSignups(query: PageQueryDto): Promise<CompanySignupPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const where = query.q
      ? or(ilike(companySignups.legalName, like(query.q)), ilike(companySignups.tradingName, like(query.q)), ilike(companySignups.email, like(query.q)))
      : undefined;
    const now = new Date();
    return this.db.tx(async (tx) => {
      const [{ total }] = await tx.select({ total: count() }).from(companySignups).where(where);
      const rows = await tx
        .select({ s: companySignups, endsOn: companies.endsOn, companyId: companies.id })
        .from(companySignups)
        .leftJoin(companies, eq(companies.id, companySignups.createdCompanyId))
        .where(where)
        .orderBy(desc(companySignups.createdAt), desc(companySignups.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return {
        items: rows.map(({ s, endsOn, companyId }) => ({
          id: s.id,
          status: s.confirmedAt ? 'confirmed' : s.expiresAt <= now ? 'expired' : 'waiting',
          legalName: s.legalName,
          tradingName: s.tradingName,
          abn: s.abn,
          abnVerified: s.abnVerified,
          address: `${s.addressLine}, ${s.suburb} ${s.state} ${s.postcode}`,
          businessType: s.businessType,
          jobsPerMonth: s.jobsPerMonth,
          installs: s.installs,
          contactName: `${s.firstName} ${s.lastName}`.trim(),
          email: s.email,
          mobile: s.mobile,
          role: s.role,
          companyId,
          needsPlan: !!companyId && endsOn === null,
          createdAt: s.createdAt.toISOString(),
        })),
        page,
        pageSize,
        total,
      };
    });
  }

  /** Deletes sign-ups that were never confirmed 30 days after their link expired (they hold personal details). */
  async purgeAbandonedSignups(now = new Date()): Promise<number> {
    return this.db.systemTx(async (tx) => {
      const rows = await tx
        .delete(companySignups)
        .where(and(isNull(companySignups.confirmedAt), sql`${companySignups.expiresAt} < ${addHours(now, -30 * 24).toISOString()}::timestamptz`))
        .returning({ id: companySignups.id });
      return rows.length;
    });
  }
}
