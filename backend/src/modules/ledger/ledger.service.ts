import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../common/errors/app-errors';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { companyCreditBalances, creditLedgerEntries, creditReservations, type LedgerEntryType } from '../../database/schema';
import { applyDeltas, movements, positiveUnits, type CreditBuckets, type CreditDeltas } from './ledger-math';

export type LedgerEntryRow = typeof creditLedgerEntries.$inferSelect;
export type CreditReservationRow = typeof creditReservations.$inferSelect;
export type ReservationReleaseReason = NonNullable<CreditReservationRow['releaseReason']>;

/** Links an entry may carry (all optional). */
export interface LedgerLinks {
  planVersionId?: string | null;
  subscriptionId?: string | null;
  jobId?: string | null;
  billingEventId?: string | null;
  paymentId?: string | null;
  reservationId?: string | null;
  adjustmentId?: string | null;
  creditPurchaseId?: string | null;
  refundId?: string | null;
  reversesEntryId?: string | null;
}

export interface PostEntryInput extends LedgerLinks {
  companyId: string;
  entryType: LedgerEntryType;
  /** Units the entry concerns, signed for adjustments (e.g. −20); positive otherwise. */
  units: number;
  deltas: CreditDeltas;
  amountCents?: number | null;
  /** Unique per company: a repeated key returns the original entry instead of posting twice. */
  idempotencyKey: string;
  description: string;
  reason?: string | null;
  /** Defaults to the signed-in user. */
  createdBy?: string | null;
  approvedBy?: string | null;
}

export interface PostedEntry {
  entry: LedgerEntryRow;
  balance: CreditBuckets;
  /** True when the idempotency key had already been posted (nothing changed). */
  replayed: boolean;
}

export interface ReserveInput {
  companyId: string;
  billingEventId: string;
  units: number;
  quoteId?: string | null;
  paymentId?: string | null;
  jobId?: string | null;
  expiresAt?: Date | null;
  createdBy?: string | null;
}

export interface ReservationResult {
  reservation: CreditReservationRow;
  entry: LedgerEntryRow;
  balance: CreditBuckets;
  replayed: boolean;
}

/** Counter names of next_reference(): LE-000001, RES-0001. */
const LEDGER_COUNTER = 'credit_ledger_entry';
const RESERVATION_COUNTER = 'credit_reservation';

/**
 * Prepaid STC credit ledger (docs/MODULES.md row 8; BRD p12 "Reserve", "Consume", "Release", "Post an
 * immutable ledger entry"). The only writer of credit_ledger_entries and company_credit_balances:
 *
 * - every posting locks the company's balance row (SELECT … FOR UPDATE), checks no bucket goes
 *   negative (422 INSUFFICIENT_CREDITS), appends one entry and moves the balance in the same transaction;
 * - postings are idempotent on (companyId, idempotencyKey): a retry returns the original entry;
 * - units are integers, amounts integer cents; entries are never updated or deleted (corrections are
 *   new entries).
 *
 * Methods join the caller's transaction when one is open (DbService.tx reuses it), so payments and
 * billing can reserve or consume credits atomically with their own writes. In a company session the
 * database only allows holds, releases and usage (tenant guard); credits are created in platform or
 * system scope.
 */
@Injectable()
export class LedgerService {
  constructor(
    private readonly db: DbService,
    private readonly refs: ReferenceService,
  ) {}

  /** Current buckets for a company (zeros when it has never had credits). */
  async balance(companyId: string): Promise<CreditBuckets> {
    return this.db.tx(async (tx) => {
      const [row] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId)).limit(1);
      return row ? buckets(row) : { availableUnits: 0, reservedUnits: 0, usedUnits: 0 };
    });
  }

  /** Appends one entry and moves the balance (see class notes). */
  async post(input: PostEntryInput): Promise<PostedEntry> {
    if (!input.idempotencyKey?.trim()) throw new RangeError('idempotencyKey is required');
    if (!Number.isSafeInteger(input.units)) throw new RangeError('units must be a whole number');
    if (input.amountCents !== undefined && input.amountCents !== null && !Number.isSafeInteger(input.amountCents)) {
      throw new RangeError('amountCents must be whole cents');
    }
    return this.db.tx(async (tx) => {
      const balance = await this.lockBalance(tx, input.companyId);
      const existing = await this.findByKey(tx, input.companyId, input.idempotencyKey);
      if (existing) return { entry: existing, balance: buckets(balance), replayed: true };

      const result = applyDeltas(buckets(balance), input.deltas);
      if (!result.ok) {
        const bucket = result.bucket === 'availableUnits' ? 'available' : result.bucket === 'reservedUnits' ? 'reserved' : 'used';
        const have = balance[result.bucket];
        throw new BusinessRuleError(
          'INSUFFICIENT_CREDITS',
          `Only ${have.toLocaleString('en-AU')} ${bucket} ${have === 1 ? 'unit is' : 'units are'} left. The balance can't go below zero.`,
          { [result.bucket]: have, shortBy: result.shortBy },
        );
      }
      const reference = await this.refs.next(LEDGER_COUNTER, 'LE', { pad: 6 }, tx);
      const [entry] = await tx
        .insert(creditLedgerEntries)
        .values({
          reference,
          companyId: input.companyId,
          entryType: input.entryType,
          units: input.units,
          availableDelta: input.deltas.availableDelta,
          reservedDelta: input.deltas.reservedDelta,
          usedDelta: input.deltas.usedDelta,
          availableAfter: result.after.availableUnits,
          reservedAfter: result.after.reservedUnits,
          amountCents: input.amountCents ?? null,
          planVersionId: input.planVersionId ?? null,
          subscriptionId: input.subscriptionId ?? null,
          jobId: input.jobId ?? null,
          billingEventId: input.billingEventId ?? null,
          paymentId: input.paymentId ?? null,
          reservationId: input.reservationId ?? null,
          adjustmentId: input.adjustmentId ?? null,
          creditPurchaseId: input.creditPurchaseId ?? null,
          refundId: input.refundId ?? null,
          reversesEntryId: input.reversesEntryId ?? null,
          idempotencyKey: input.idempotencyKey,
          description: input.description,
          reason: input.reason ?? null,
          createdBy: input.createdBy === undefined ? (RequestContext.actor()?.userId ?? null) : input.createdBy,
          approvedBy: input.approvedBy ?? null,
          correlationId: RequestContext.requestId() ?? null,
        })
        .returning();
      if (input.deltas.availableDelta || input.deltas.reservedDelta || input.deltas.usedDelta) {
        await tx
          .update(companyCreditBalances)
          .set({ ...result.after, updatedAt: new Date(), rowVersion: sql`${companyCreditBalances.rowVersion} + 1` })
          .where(eq(companyCreditBalances.companyId, input.companyId));
      }
      return { entry, balance: result.after, replayed: false };
    });
  }

  /** Adds available units (purchase, grant, allowance, opening balance). */
  credit(input: Omit<PostEntryInput, 'deltas' | 'entryType'> & { entryType: 'purchase' | 'grant' | 'allowance' | 'opening' }): Promise<PostedEntry> {
    positiveUnits(input.units);
    return this.post({ ...input, deltas: movements.credit(input.units) });
  }

  /** Removes available units (expiry). */
  expire(input: Omit<PostEntryInput, 'deltas' | 'entryType'>): Promise<PostedEntry> {
    positiveUnits(input.units);
    return this.post({ ...input, entryType: 'expiry', units: -input.units, deltas: movements.debit(input.units) });
  }

  /**
   * Signed manual correction (S14-A approval): +units add available credits, −units remove them
   * (422 INSUFFICIENT_CREDITS when fewer are available).
   */
  adjust(input: Omit<PostEntryInput, 'deltas' | 'entryType'>): Promise<PostedEntry> {
    if (!Number.isSafeInteger(input.units) || input.units === 0) throw new RangeError('units must be a non-zero whole number');
    const deltas = input.units > 0 ? movements.credit(input.units) : movements.debit(-input.units);
    return this.post({ ...input, entryType: 'adjustment', deltas });
  }

  /**
   * Holds credits for one billing event's checkout (RES-####; available → reserved). One held
   * reservation per event: repeating the call for the same event and units returns the existing hold.
   */
  async reserve(input: ReserveInput): Promise<ReservationResult> {
    positiveUnits(input.units);
    return this.db.tx(async (tx) => {
      await this.lockBalance(tx, input.companyId);
      const [held] = await tx
        .select()
        .from(creditReservations)
        .where(and(eq(creditReservations.billingEventId, input.billingEventId), eq(creditReservations.status, 'held')))
        .limit(1);
      if (held) {
        if (held.units !== input.units || held.companyId !== input.companyId) {
          throw new ConflictError('RESERVATION_EXISTS', `${held.reference} already holds ${held.units} units for this export. Release it first.`, {
            reservationId: held.id,
            reference: held.reference,
          });
        }
        const entry = (await this.findByKey(tx, input.companyId, `reservation:${held.id}:hold`))!;
        return { reservation: held, entry, balance: await this.balance(input.companyId), replayed: true };
      }
      const reference = await this.refs.next(RESERVATION_COUNTER, 'RES', { pad: 4 }, tx);
      const [reservation] = await tx
        .insert(creditReservations)
        .values({
          reference,
          companyId: input.companyId,
          billingEventId: input.billingEventId,
          quoteId: input.quoteId ?? null,
          paymentId: input.paymentId ?? null,
          units: input.units,
          status: 'held',
          expiresAt: input.expiresAt ?? null,
          createdBy: input.createdBy === undefined ? (RequestContext.actor()?.userId ?? null) : input.createdBy,
        })
        .returning();
      const posted = await this.post({
        companyId: input.companyId,
        entryType: 'hold',
        units: input.units,
        deltas: movements.hold(input.units),
        reservationId: reservation.id,
        billingEventId: input.billingEventId,
        paymentId: input.paymentId ?? null,
        jobId: input.jobId ?? null,
        idempotencyKey: `reservation:${reservation.id}:hold`,
        description: `Credits reserved ${reservation.reference}`,
        createdBy: input.createdBy,
      });
      return { reservation, entry: posted.entry, balance: posted.balance, replayed: false };
    });
  }

  /** Consumes a held reservation on verified payment success (reserved → used). Idempotent. */
  async consume(reservationId: string, options: { paymentId?: string | null; jobId?: string | null } = {}): Promise<ReservationResult> {
    return this.db.tx(async (tx) => {
      const reservation = await this.lockReservation(tx, reservationId);
      const key = `reservation:${reservation.id}:consume`;
      if (reservation.status === 'consumed') {
        const entry = (await this.findByKey(tx, reservation.companyId, key))!;
        return { reservation, entry, balance: await this.balance(reservation.companyId), replayed: true };
      }
      if (reservation.status !== 'held') {
        throw new ConflictError('RESERVATION_RELEASED', `${reservation.reference} was released and can't be used. Start a new checkout.`);
      }
      const paymentId = reservation.paymentId ?? options.paymentId ?? null;
      const [updated] = await tx
        .update(creditReservations)
        .set({ status: 'consumed', consumedAt: new Date(), paymentId, updatedAt: new Date() })
        .where(eq(creditReservations.id, reservation.id))
        .returning();
      const posted = await this.post({
        companyId: reservation.companyId,
        entryType: 'usage',
        units: reservation.units,
        deltas: movements.consume(reservation.units),
        reservationId: reservation.id,
        billingEventId: reservation.billingEventId,
        paymentId,
        jobId: options.jobId ?? null,
        idempotencyKey: key,
        description: `Credits used ${reservation.reference}`,
      });
      return { reservation: updated, entry: posted.entry, balance: posted.balance, replayed: false };
    });
  }

  /** Releases a held reservation (reserved → available). Idempotent; a consumed hold cannot be released. */
  async release(reservationId: string, reason: ReservationReleaseReason, releasedBy?: string | null): Promise<ReservationResult> {
    return this.db.tx(async (tx) => {
      const reservation = await this.lockReservation(tx, reservationId);
      const key = `reservation:${reservation.id}:release`;
      if (reservation.status === 'released') {
        const entry = (await this.findByKey(tx, reservation.companyId, key))!;
        return { reservation, entry, balance: await this.balance(reservation.companyId), replayed: true };
      }
      if (reservation.status !== 'held') {
        throw new ConflictError('RESERVATION_CONSUMED', `${reservation.reference} was already used and can't be released.`);
      }
      const by = releasedBy === undefined ? (RequestContext.actor()?.userId ?? null) : releasedBy;
      const [updated] = await tx
        .update(creditReservations)
        .set({ status: 'released', releasedAt: new Date(), releaseReason: reason, releasedBy: by, updatedAt: new Date() })
        .where(eq(creditReservations.id, reservation.id))
        .returning();
      const posted = await this.post({
        companyId: reservation.companyId,
        entryType: 'release',
        units: reservation.units,
        deltas: movements.release(reservation.units),
        reservationId: reservation.id,
        billingEventId: reservation.billingEventId,
        paymentId: reservation.paymentId,
        idempotencyKey: key,
        description: `Reservation released ${reservation.reference}`,
        reason,
        createdBy: by,
      });
      return { reservation: updated, entry: posted.entry, balance: posted.balance, replayed: false };
    });
  }

  /** Entry previously posted with this key, if any. */
  async findEntry(companyId: string, idempotencyKey: string): Promise<LedgerEntryRow | null> {
    return this.db.tx((tx) => this.findByKey(tx, companyId, idempotencyKey));
  }

  private async findByKey(tx: Tx, companyId: string, key: string): Promise<LedgerEntryRow | null> {
    const [row] = await tx
      .select()
      .from(creditLedgerEntries)
      .where(and(eq(creditLedgerEntries.companyId, companyId), eq(creditLedgerEntries.idempotencyKey, key)))
      .limit(1);
    return row ?? null;
  }

  /** Ensures the balance row exists and locks it for the rest of the transaction. */
  private async lockBalance(tx: Tx, companyId: string): Promise<typeof companyCreditBalances.$inferSelect> {
    await tx.insert(companyCreditBalances).values({ companyId }).onConflictDoNothing({ target: companyCreditBalances.companyId });
    const [row] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId)).for('update');
    if (!row) throw new NotFoundError('Company', "We can't find this company.");
    return row;
  }

  private async lockReservation(tx: Tx, reservationId: string): Promise<CreditReservationRow> {
    const [peek] = await tx.select({ companyId: creditReservations.companyId }).from(creditReservations).where(eq(creditReservations.id, reservationId)).limit(1);
    if (!peek) throw new NotFoundError('Credit reservation', "We can't find this credit reservation.");
    // Balance first, then the reservation: the same lock order as reserve() avoids deadlocks.
    await this.lockBalance(tx, peek.companyId);
    const [row] = await tx.select().from(creditReservations).where(eq(creditReservations.id, reservationId)).for('update');
    return row;
  }
}

function buckets(row: { availableUnits: number; reservedUnits: number; usedUnits: number }): CreditBuckets {
  return { availableUnits: row.availableUnits, reservedUnits: row.reservedUnits, usedUnits: row.usedUnits };
}
