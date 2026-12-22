import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { CheckoutService } from './checkout.service';
import { GatewayService } from './gateway.service';
import { PaymentSettingsController, ReconciliationController, TransactionsController } from './payments.controller';
import { ProviderRegistry, SandboxStoreService } from './provider-registry';
import { ReconciliationItems } from './reconciliation-items';
import { PaymentsReconciliationJob } from './reconciliation.job';
import { ReconciliationService } from './reconciliation.service';
import { RefundsService } from './refunds.service';
import { SettlementService } from './settlement.service';
import { TransactionsService } from './transactions.service';
import { WebhookService } from './webhook.service';
import { PaymentWebhooksController } from './webhooks.controller';

/**
 * payments feature module (docs/MODULES.md row 14): S15 gateway settings and live-mode gate, UI-05
 * transactions and reconciliation queue, S16 transaction review with second-person refunds, the public
 * provider webhook, the sandbox simulator and the daily reconciliation job.
 *
 * Exported for billing (wave 3c): CheckoutService (hosted sessions, provider look-ups), SettlementService
 * (settlement listeners), GatewayService (active gateway), RefundsService and ProviderRegistry.
 */
@Module({
  imports: [LedgerModule],
  controllers: [PaymentSettingsController, TransactionsController, ReconciliationController, PaymentWebhooksController],
  providers: [
    SandboxStoreService,
    ProviderRegistry,
    GatewayService,
    ReconciliationItems,
    SettlementService,
    RefundsService,
    WebhookService,
    CheckoutService,
    TransactionsService,
    ReconciliationService,
    PaymentsReconciliationJob,
  ],
  exports: [CheckoutService, SettlementService, GatewayService, RefundsService, ProviderRegistry, ReconciliationService],
})
export class PaymentsModule {}
