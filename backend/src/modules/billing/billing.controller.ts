import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { ApiCsvResponse } from '../../common/http/csv';
import { Idempotent } from '../../core/idempotency';
import { BillingEventsService } from './billing-events.service';
import { BillingGateService } from './billing-gate.service';
import { BillingSummaryService } from './billing-summary.service';
import { CreditPurchasesService } from './credit-purchases.service';
import { AgreeCreditDto, CheckoutDto, CreditUnitsDto, FeeEstimateDto, InvoiceListQueryDto, ResendReceiptDto } from './dto/billing.dto';
import {
  BillingEventView,
  BillingSummary,
  CheckoutResult,
  CreditPurchaseCreated,
  CreditPurchasePreview,
  ExportGateView,
  FeeEstimateResult,
  InvoiceDetail,
  InvoicePage,
  PaymentStatusView,
  ReceiptResent,
  SignedUrl,
} from './dto/billing.response';
import { InvoicesService } from './invoices.service';
import { PaymentStatusService } from './payment-status.service';

const pipe = (entity: string, message: string) => new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError(entity, message) });
const eventPipe = pipe('billing_event', 'Billing event not found.');
const invoicePipe = pipe('invoice', 'Invoice not found.');
const paymentPipe = pipe('payment', 'Payment not found.');
const jobPipe = pipe('job', 'Job not found.');

/**
 * Company billing (MODULES row 29; C21, C22, C23, C35, C36, C46, C47, C49, UI-11). Every route is scoped to
 * the session's company; another company's ids are 404. Money movement needs a recent step-up. The
 * credit statement (/billing/credits/ledger) is served by the ledger module.
 */
@ApiTags('Billing')
@Controller('billing')
export class BillingController {
  constructor(
    private readonly summaries: BillingSummaryService,
    private readonly events: BillingEventsService,
    private readonly gate: BillingGateService,
    private readonly paymentsView: PaymentStatusService,
    private readonly purchases: CreditPurchasesService,
    private readonly invoices: InvoicesService,
  ) {}

  // ------------------------------------------------------------------ C21 / UI-11

  @Get('summary')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'C21: plan, rate (current and upcoming), seats, month usage, credits, unpaid exports, credit purchase options' })
  @ApiOkResponse({ type: BillingSummary })
  summary(@CurrentActor() actor: Actor): Promise<BillingSummary> {
    return this.summaries.summary(actor);
  }

  @Post('fee-estimate')
  @HttpCode(200)
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'UI-11 fee estimator: entered certificate quantities × the published rates (nothing stored)' })
  @ApiOkResponse({ type: FeeEstimateResult })
  @ApiUnprocessableEntityResponse({ description: 'NO_PUBLISHED_RATE' })
  feeEstimate(@CurrentActor() actor: Actor, @Body() dto: FeeEstimateDto): Promise<FeeEstimateResult> {
    return this.summaries.feeEstimate(actor, dto);
  }

  // ------------------------------------------------------------------ invoices (C21, C35)

  @Get('invoices')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'C21 invoices, newest first' })
  @ApiOkResponse({ type: InvoicePage })
  listInvoices(@CurrentActor() actor: Actor, @Query() query: InvoiceListQueryDto): Promise<InvoicePage> {
    return this.invoices.list(actor, query);
  }

  @Get('invoices/export')
  @RequirePermissions('billing.invoices')
  @ApiOperation({ summary: 'C21 "Export CSV" (invoices_{companyCode}_{YYYYMMDD}.csv; audited as billing.invoices.exported)' })
  @ApiCsvResponse()
  async exportInvoices(@CurrentActor() actor: Actor, @Res() res: Response): Promise<void> {
    await this.invoices.export(actor, res);
  }

  @Get('invoices/:invoiceId')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'C35 invoice with lines, refunds and receipt delivery' })
  @ApiOkResponse({ type: InvoiceDetail })
  invoice(@CurrentActor() actor: Actor, @Param('invoiceId', invoicePipe) invoiceId: string): Promise<InvoiceDetail> {
    return this.invoices.detail(actor, invoiceId);
  }

  @Post('invoices/:invoiceId/download-url')
  @HttpCode(200)
  @RequirePermissions('billing.invoices')
  @ApiOperation({ summary: 'C35 "Download PDF": short-lived signed URL (logged; audited as invoice.downloaded)' })
  @ApiOkResponse({ type: SignedUrl })
  @ApiConflictResponse({ description: 'PDF_NOT_READY' })
  downloadUrl(@CurrentActor() actor: Actor, @Param('invoiceId', invoicePipe) invoiceId: string): Promise<SignedUrl> {
    return this.invoices.downloadUrl(actor, invoiceId);
  }

  @Post('invoices/:invoiceId/resend')
  @HttpCode(202)
  @RequirePermissions('billing.invoices')
  @ApiOperation({ summary: 'C35 "Resend receipt" (billing.receiptResendPerHour per invoice; audited as receipt.resent)' })
  @ApiAcceptedResponse({ type: ReceiptResent })
  @ApiTooManyRequestsResponse({ description: 'Resend limit reached for this hour.' })
  resend(@CurrentActor() actor: Actor, @Param('invoiceId', invoicePipe) invoiceId: string, @Body() dto: ResendReceiptDto): Promise<ReceiptResent> {
    return this.invoices.resend(actor, invoiceId, dto.recipient);
  }

  // ------------------------------------------------------------------ export gate (reports, C19)

  @Get('jobs/:jobId/export-gate')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Whether the approved revision of a job is paid, covered, awaiting payment or blocked' })
  @ApiOkResponse({ type: ExportGateView })
  exportGate(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<ExportGateView> {
    return this.gate.gate(actor.companyId!, jobId);
  }

  @Post('jobs/:jobId/export-event')
  @HttpCode(200)
  @Idempotent()
  @RequirePermissions('billing.checkout')
  @ApiOperation({ summary: 'Create the billing event of the approved revision (export, or delta for a changed job; BRD-p12-20)' })
  @ApiOkResponse({ type: ExportGateView })
  @ApiConflictResponse({ description: 'PAYMENT_PENDING (an earlier version is still waiting for the provider)' })
  @ApiUnprocessableEntityResponse({ description: 'ESTIMATE_UNAVAILABLE' })
  ensureExportEvent(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<ExportGateView> {
    return this.gate.ensureExportEvent(actor.companyId!, jobId, actor.userId);
  }

  // ------------------------------------------------------------------ C22

  @Get('events/:billingEventId')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'C22: billing event, job, current quote, credits, defaults and blockers' })
  @ApiOkResponse({ type: BillingEventView })
  event(@CurrentActor() actor: Actor, @Param('billingEventId', eventPipe) id: string): Promise<BillingEventView> {
    return this.events.view(actor, id);
  }

  @Post('events/:billingEventId/quotes')
  @Idempotent()
  @RequirePermissions('billing.checkout')
  @ApiOperation({ summary: 'Create or refresh the fee quote (snapshots estimate, rate, allowance, credits and tax)' })
  @ApiCreatedResponse({ type: BillingEventView })
  @ApiConflictResponse({ description: 'ALREADY_PAID, JOB_CHANGED, PAYMENT_PENDING, AGREEMENT_REQUIRED' })
  @ApiUnprocessableEntityResponse({ description: 'ESTIMATE_UNAVAILABLE, NO_PUBLISHED_RATE, NO_ACTIVE_PLAN, JOB_TYPE_NOT_ELIGIBLE, TAX_NOT_CONFIGURED' })
  createQuote(@CurrentActor() actor: Actor, @Param('billingEventId', eventPipe) id: string): Promise<BillingEventView> {
    return this.events.createQuote(actor, id);
  }

  @Post('events/:billingEventId/checkout')
  @Idempotent({ required: true })
  @RequireStepUp()
  @RequirePermissions('billing.checkout')
  @ApiOperation({ summary: 'C22 "Continue to checkout": reserve credits and open hosted checkout for the shortfall (or settle with credits)' })
  @ApiCreatedResponse({ type: CheckoutResult })
  @ApiConflictResponse({ description: 'QUOTE_EXPIRED, CREDITS_CHANGED, PAYMENT_PENDING, ALREADY_PAID, JOB_CHANGED' })
  @ApiServiceUnavailableResponse({ description: 'GATEWAY_UNAVAILABLE (with retryReference)' })
  checkout(
    @CurrentActor() actor: Actor,
    @Param('billingEventId', eventPipe) id: string,
    @Body() dto: CheckoutDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<CheckoutResult> {
    return this.events.startCheckout(actor, id, dto, key);
  }

  @Post('events/:billingEventId/agreement')
  @HttpCode(200)
  @Idempotent()
  @RequirePermissions('billing.checkout')
  @ApiOperation({ summary: 'Agree the credit of a changed job with fewer units (BRD-p12-20); posts the credit to prepaid credits' })
  @ApiOkResponse({ type: BillingEventView })
  @ApiConflictResponse({ description: 'STALE, ALREADY_AGREED, JOB_CHANGED' })
  async agree(@CurrentActor() actor: Actor, @Param('billingEventId', eventPipe) id: string, @Body() dto: AgreeCreditDto): Promise<BillingEventView> {
    await this.gate.agreeCredit(actor.companyId!, id, actor.userId, dto.rowVersion);
    return this.events.view(actor, id);
  }

  // ------------------------------------------------------------------ C23 / C36 / C47 / C49

  @Get('payments/:paymentId')
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Payment status view (C47 pending, C23 confirmed, C49 credits receipt, C36 unsuccessful)' })
  @ApiOkResponse({ type: PaymentStatusView })
  payment(@CurrentActor() actor: Actor, @Param('paymentId', paymentPipe) id: string): Promise<PaymentStatusView> {
    return this.paymentsView.view(actor, id);
  }

  @Post('payments/:paymentId/refresh')
  @HttpCode(200)
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'C47 "Check status": authenticated provider look-up (cooldown billing.paymentLookupCooldownSeconds)' })
  @ApiOkResponse({ type: PaymentStatusView })
  @ApiTooManyRequestsResponse({ description: 'Checked too recently.' })
  refresh(@CurrentActor() actor: Actor, @Param('paymentId', paymentPipe) id: string): Promise<PaymentStatusView> {
    return this.paymentsView.refresh(actor, id);
  }

  // ------------------------------------------------------------------ C46

  @Post('credit-purchases/preview')
  @HttpCode(200)
  @RequirePermissions('billing.credits')
  @ApiOperation({ summary: 'C46 purchase preview: unit price, amount, tax, balance before and after, expiry' })
  @ApiOkResponse({ type: CreditPurchasePreview })
  @ApiUnprocessableEntityResponse({ description: 'CREDITS_NOT_OFFERED, NO_PUBLISHED_RATE, TAX_NOT_CONFIGURED, or units out of bounds' })
  preview(@CurrentActor() actor: Actor, @Body() dto: CreditUnitsDto): Promise<CreditPurchasePreview> {
    return this.purchases.preview(actor, dto.units);
  }

  @Post('credit-purchases')
  @Idempotent({ required: true })
  @RequireStepUp()
  @RequirePermissions('billing.credits')
  @ApiOperation({ summary: 'C46 "Continue to checkout": create the pending purchase and open hosted checkout' })
  @ApiCreatedResponse({ type: CreditPurchaseCreated })
  @ApiConflictResponse({ description: 'PURCHASE_PENDING' })
  @ApiServiceUnavailableResponse({ description: 'GATEWAY_UNAVAILABLE' })
  purchase(@CurrentActor() actor: Actor, @Body() dto: CreditUnitsDto, @Headers('idempotency-key') key?: string): Promise<CreditPurchaseCreated> {
    return this.purchases.create(actor, dto.units, key);
  }
}
