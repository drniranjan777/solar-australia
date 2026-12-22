import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { PaymentsModule } from '../payments/payments.module';
import { BillingEventsService } from './billing-events.service';
import { BillingGateService } from './billing-gate.service';
import { BillingSettlementService } from './billing-settlement.service';
import { BillingSummaryService } from './billing-summary.service';
import { BillingController } from './billing.controller';
import { CreditPurchasesService } from './credit-purchases.service';
import { InvoicesService } from './invoices.service';
import { PaymentStatusService } from './payment-status.service';

/**
 * Company billing (MODULES row 29): C21 summary and invoices, C22 quotes and checkout, payment status
 * pages, C46 credit purchases, receipts (invoices, PDF, email) and the export gate for reports
 * (BillingGateService, exported).
 */
@Module({
  imports: [LedgerModule, PaymentsModule],
  controllers: [BillingController],
  providers: [
    BillingGateService,
    BillingEventsService,
    BillingSummaryService,
    CreditPurchasesService,
    PaymentStatusService,
    InvoicesService,
    BillingSettlementService,
  ],
  exports: [BillingGateService],
})
export class BillingModule {}
