import { Global, Module } from '@nestjs/common';
import { AccountingController } from './accounting.controller';
import { AccountingReportsService } from './accounting-reports.service';
import { AssetsService } from './assets.service';
import { CashFlowForecastService } from './cash-flow-forecast.service';
import { DashboardService } from './dashboard.service';
import { LedgerQueryService } from './ledger-query.service';
import { LedgerSyncService } from './ledger-sync.service';
import { ManualJournalsService } from './manual-journals.service';
import { MoneyFlowsService } from './money-flows.service';
import { VatService } from './vat.service';

/**
 * Central accounting: double-entry ledger + every report built on it.
 * Global so Finance, Payroll, CRM and the CEO dashboard all read the same
 * reconciled figures.
 */
@Global()
@Module({
  controllers: [AccountingController],
  providers: [
    LedgerSyncService,
    LedgerQueryService,
    AccountingReportsService,
    CashFlowForecastService,
    VatService,
    AssetsService,
    ManualJournalsService,
    MoneyFlowsService,
    DashboardService,
  ],
  exports: [LedgerSyncService, LedgerQueryService, AccountingReportsService, AssetsService, VatService, DashboardService],
})
export class AccountingModule {}
