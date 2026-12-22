import { Module } from '@nestjs/common';
import { CreditAdjustmentsService } from './credit-adjustments.service';
import { CompanyCreditLedgerController, CreditAdjustmentsController, PlatformLedgerController } from './ledger.controller';
import { LedgerReadService } from './ledger-read.service';
import { LedgerService } from './ledger.service';

/**
 * ledger feature module (docs/MODULES.md row 8): S14 usage ledger and export, S25/S14-A credit
 * adjustments, the company credit statement, and LedgerService (balances, reserve, consume, release,
 * postings) exported for payments and billing.
 */
@Module({
  controllers: [PlatformLedgerController, CreditAdjustmentsController, CompanyCreditLedgerController],
  providers: [LedgerService, LedgerReadService, CreditAdjustmentsService],
  exports: [LedgerService],
})
export class LedgerModule {}
