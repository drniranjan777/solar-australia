import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import { ApiCsvResponse } from '../../common/http/csv';
import { Idempotent } from '../../core/idempotency';
import { CheckoutService } from './checkout.service';
import {
  AttentionQueryDto,
  CandidateQueryDto,
  DecideRefundDto,
  EnvironmentParamDto,
  LiveModeDto,
  RefundRequestDto,
  ResolveItemDto,
  SaveGatewayDto,
  TransactionFiltersDto,
} from './dto/payments.dto';
import {
  RefundApproverList,
  AttentionPage,
  BillingEventCandidateList,
  CreatedRefundRequest,
  GatewayConfig,
  GatewayTestResult,
  PaymentHealth,
  ProviderList,
  ReconciliationItemDetail,
  TransactionDetail,
  TransactionPage,
} from './dto/payments.response';
import { GatewayService } from './gateway.service';
import { ReconciliationService } from './reconciliation.service';
import { RefundsService } from './refunds.service';
import { TransactionsService } from './transactions.service';
import { WebhookService } from './webhook.service';

/** S15 payment settings. */
@ApiTags('Payments')
@Controller('platform/payments')
export class PaymentSettingsController {
  constructor(
    private readonly gateway: GatewayService,
    private readonly webhooks: WebhookService,
  ) {}

  @Get('providers')
  @RequireAnyPermission('platform.payments.read', 'platform.payments.manage')
  @ApiOperation({ summary: 'S15 provider adapters available in this deployment' })
  @ApiOkResponse({ type: ProviderList })
  providers(): ProviderList {
    return { items: this.gateway.providers() };
  }

  @Get('health')
  @RequireAnyPermission('platform.payments.read', 'platform.payments.manage')
  @ApiOperation({ summary: 'S15 connection health, webhook signature status, live-mode state and release gate' })
  @ApiOkResponse({ type: PaymentHealth })
  health(): Promise<PaymentHealth> {
    return this.gateway.health();
  }

  @Get('gateway/:environment')
  @RequireAnyPermission('platform.payments.read', 'platform.payments.manage')
  @ApiOperation({ summary: 'S15 masked gateway configuration of one environment (secrets are never returned)' })
  @ApiOkResponse({ type: GatewayConfig })
  get(@Param() params: EnvironmentParamDto): Promise<GatewayConfig> {
    return this.gateway.get(params.environment);
  }

  @Put('gateway/:environment')
  @RequirePermissions('platform.payments.manage')
  @ApiOperation({
    summary: 'S15 "Save settings": provider, merchant id and write-only keys; resets the test status (step-up when a secret or live changes)',
  })
  @ApiOkResponse({ type: GatewayConfig })
  @ApiConflictResponse({ description: 'STALE_VERSION' })
  @ApiUnprocessableEntityResponse({ description: 'Validation or PROVIDER_NOT_LIVE_CAPABLE' })
  save(@Param() params: EnvironmentParamDto, @Body() dto: SaveGatewayDto): Promise<GatewayConfig> {
    return this.gateway.save(params.environment, dto);
  }

  @Post('gateway/:environment/test')
  @HttpCode(200)
  @RequirePermissions('platform.payments.manage')
  @ApiOperation({ summary: 'S15 "Test connection": authenticated provider check plus a signed test webhook (audited)' })
  @ApiOkResponse({ type: GatewayTestResult })
  test(@Param() params: EnvironmentParamDto): Promise<GatewayTestResult> {
    return this.gateway.test(params.environment, (g) => this.webhooks.signedPing(g.credentials.merchantId, g.credentials.webhookSigningKey ?? ''));
  }

  @Post('live-mode')
  @HttpCode(200)
  @RequirePermissions('platform.payments.manage')
  @RequireStepUp()
  @ApiOperation({
    summary: 'S15 "Enable live payments" / "Return to sandbox" (step-up; enabling requires a tested live configuration and the Finance release gate, BRD p18-36)',
  })
  @ApiOkResponse({ type: PaymentHealth })
  @ApiUnprocessableEntityResponse({ description: 'LIVE_CONFIG_NOT_TESTED, RELEASE_GATE_NOT_APPROVED, PROVIDER_NOT_LIVE_CAPABLE' })
  liveMode(@Body() dto: LiveModeDto): Promise<PaymentHealth> {
    return this.gateway.setLiveMode(dto);
  }
}

/** UI-05 transactions and S16 transaction review. */
@ApiTags('Payments')
@Controller('platform')
export class TransactionsController {
  constructor(
    private readonly transactions: TransactionsService,
    private readonly refunds: RefundsService,
    private readonly checkout: CheckoutService,
  ) {}

  @Get('transactions')
  @RequirePermissions('platform.payments.read')
  @ApiOperation({ summary: 'UI-05 payment attempts and confirmed refunds with KPIs (cash basis, platform time zone)' })
  @ApiOkResponse({ type: TransactionPage })
  list(@Query() query: TransactionFiltersDto): Promise<TransactionPage> {
    return this.transactions.list(query);
  }

  @Get('transactions/attention')
  @RequirePermissions('platform.payments.read')
  @ApiOperation({ summary: 'UI-05 "Needs attention": open reconciliation items, unretried failed payments, refunds awaiting approval' })
  @ApiOkResponse({ type: AttentionPage })
  attention(@Query() query: AttentionQueryDto): Promise<AttentionPage> {
    return this.transactions.attention(query);
  }

  @Get('transactions/export')
  @RequirePermissions('platform.payments.read')
  @ApiOperation({ summary: 'UI-05 "Export" with the current filters (audited as transactions.exported; provider references only)' })
  @ApiCsvResponse()
  async export(@Query() query: TransactionFiltersDto, @Res() res: Response): Promise<void> {
    await this.transactions.export(res, query);
  }

  @Get('transactions/:transactionId')
  @RequirePermissions('platform.payments.read')
  @ApiOperation({ summary: 'S16 transaction detail with provider and export timeline, refundable amount and open refund request' })
  @ApiOkResponse({ type: TransactionDetail })
  detail(@Param('transactionId', ParseUUIDPipe) transactionId: string): Promise<TransactionDetail> {
    return this.transactions.detail(transactionId);
  }

  @Post('transactions/:transactionId/verify')
  @HttpCode(200)
  @RequireAnyPermission('platform.payments.manage', 'platform.payments.reconcile')
  @ApiOperation({ summary: 'S16 "Check with provider": authenticated provider look-up of a pending payment (cooldown applies)' })
  @ApiOkResponse({ type: TransactionDetail })
  async verify(@Param('transactionId', ParseUUIDPipe) transactionId: string): Promise<TransactionDetail> {
    await this.checkout.verify(transactionId);
    return this.transactions.detail(transactionId);
  }

  @Get('transactions/:transactionId/refund-approvers')
  @RequirePermissions('platform.payments.refund')
  @ApiOperation({ summary: 'S16 approvers: active platform users with the refund permission, excluding the requester' })
  @ApiOkResponse({ type: RefundApproverList })
  async approvers(@Param('transactionId', ParseUUIDPipe) _transactionId: string): Promise<RefundApproverList> {
    return { items: await this.refunds.approvers() };
  }

  @Post('transactions/:transactionId/refund-requests')
  @RequirePermissions('platform.payments.refund')
  @Idempotent()
  @ApiOperation({ summary: 'S16 "Submit request": refund request with a named second-person approver (no money moves yet)' })
  @ApiCreatedResponse({ type: CreatedRefundRequest })
  @ApiConflictResponse({ description: 'REFUND_ALREADY_OPEN, REFERENCE_IN_USE' })
  @ApiUnprocessableEntityResponse({ description: 'Amount above the refundable maximum, approver is the requester, policy' })
  requestRefund(@Param('transactionId', ParseUUIDPipe) transactionId: string, @Body() dto: RefundRequestDto): Promise<CreatedRefundRequest> {
    return this.refunds.request(transactionId, dto);
  }

  @Post('refund-requests/:refundId/approve')
  @HttpCode(200)
  @RequirePermissions('platform.payments.refund')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'Second-person approval (named approver only; step-up): submits the refund to the provider' })
  @ApiOkResponse({ type: TransactionDetail })
  @ApiForbiddenResponse({ description: 'NOT_NAMED_APPROVER' })
  async approve(@Param('refundId', ParseUUIDPipe) refundId: string, @Body() dto: DecideRefundDto): Promise<TransactionDetail> {
    const refund = await this.refunds.approve(refundId, dto);
    return this.transactions.detail(refund.paymentId);
  }

  @Post('refund-requests/:refundId/reject')
  @HttpCode(200)
  @RequirePermissions('platform.payments.refund')
  @ApiOperation({ summary: 'Named approver rejects the refund request (note required)' })
  @ApiOkResponse({ type: TransactionDetail })
  async reject(@Param('refundId', ParseUUIDPipe) refundId: string, @Body() dto: DecideRefundDto): Promise<TransactionDetail> {
    const paymentId = await this.refunds.reject(refundId, dto);
    return this.transactions.detail(paymentId);
  }

  @Post('refund-requests/:refundId/withdraw')
  @HttpCode(200)
  @RequirePermissions('platform.payments.refund')
  @ApiOperation({ summary: 'Requester withdraws a refund request that is still awaiting approval' })
  @ApiOkResponse({ type: TransactionDetail })
  async withdraw(@Param('refundId', ParseUUIDPipe) refundId: string, @Body() dto: DecideRefundDto): Promise<TransactionDetail> {
    const paymentId = await this.refunds.withdraw(refundId, dto);
    return this.transactions.detail(paymentId);
  }
}

/** UI-05 "Resolve payment event" (reconciliation queue). */
@ApiTags('Payments')
@Controller('platform/reconciliation-items')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get(':itemId')
  @RequireAnyPermission('platform.payments.read', 'platform.payments.reconcile')
  @ApiOperation({ summary: 'Reconciliation item with the provider event and the resolutions it allows' })
  @ApiOkResponse({ type: ReconciliationItemDetail })
  detail(@Param('itemId', ParseUUIDPipe) itemId: string): Promise<ReconciliationItemDetail> {
    return this.reconciliation.detail(itemId);
  }

  @Get(':itemId/billing-events')
  @RequirePermissions('platform.payments.reconcile')
  @ApiOperation({ summary: 'Unpaid billing events a captured provider payment could be matched to' })
  @ApiOkResponse({ type: BillingEventCandidateList })
  async candidates(@Param('itemId', ParseUUIDPipe) itemId: string, @Query() query: CandidateQueryDto): Promise<BillingEventCandidateList> {
    return { items: await this.reconciliation.candidates(itemId, query) };
  }

  @Post(':itemId/resolve')
  @HttpCode(200)
  @RequirePermissions('platform.payments.reconcile')
  @Idempotent()
  @ApiOperation({
    summary: 'Resolve: match to a billing event (server re-verifies company, currency and amount), mark for refund, duplicate or investigated',
  })
  @ApiOkResponse({ type: ReconciliationItemDetail })
  @ApiConflictResponse({ description: 'ITEM_ALREADY_RESOLVED, STALE_VERSION, PROVIDER_PAYMENT_LINKED' })
  resolve(@Param('itemId', ParseUUIDPipe) itemId: string, @Body() dto: ResolveItemDto): Promise<ReconciliationItemDetail> {
    return this.reconciliation.resolve(itemId, dto);
  }
}
