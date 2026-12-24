import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssetCategory, AssetStatus } from '@prisma/client';
import { Response } from 'express';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { CurrentUser, JwtPayload } from '../auth/decorators/current-user.decorator';
import { AccountingReportsService } from './accounting-reports.service';
import { AssetsService } from './assets.service';
import { CashFlowForecastService } from './cash-flow-forecast.service';
import { DashboardService } from './dashboard.service';
import {
  AsOfDto,
  CreateManualJournalDto,
  DashboardQueryDto,
  DateRangeDto,
  ForecastQueryDto,
  JournalQueryDto,
  PerformanceQueryDto,
  VatExportQueryDto,
  VatQueryDto,
} from './dto/accounting.dto';
import { CreateFixedAssetDto, DisposeFixedAssetDto, UpdateFixedAssetDto } from './dto/fixed-asset.dto';
import { LedgerQueryService } from './ledger-query.service';
import { LedgerSyncService } from './ledger-sync.service';
import { ManualJournalsService } from './manual-journals.service';
import { MoneyFlowsService } from './money-flows.service';
import { VatService } from './vat.service';

const ok = <T>(data: T, message = 'OK') => ({ data, message, statusCode: HttpStatus.OK });

@ApiTags('accounting')
@ApiBearerAuth()
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly reports: AccountingReportsService,
    private readonly forecastService: CashFlowForecastService,
    private readonly ledger: LedgerQueryService,
    private readonly syncService: LedgerSyncService,
    private readonly journals: ManualJournalsService,
    private readonly vat: VatService,
    private readonly assets: AssetsService,
    private readonly moneyFlows: MoneyFlowsService,
    private readonly dashboard: DashboardService,
  ) {}

  // ─── Accounting reports ───────────────────────────────────────

  @Get('balance-sheet')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Automatic balance sheet from the central ledger' })
  async balanceSheet(@Query() q: AsOfDto) {
    return ok(await this.reports.balanceSheet(q.asOf));
  }

  @Get('profit-and-loss')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Profit & Loss (income statement) from the central ledger' })
  async profitAndLoss(@Query() q: DateRangeDto) {
    return ok(await this.reports.profitAndLoss(q.from, q.to));
  }

  @Get('cash-flow-statement')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Cash flow statement (direct method) with reserve movements shown separately' })
  async cashFlowStatement(@Query() q: DateRangeDto) {
    return ok(await this.reports.cashFlowStatement(q.from, q.to));
  }

  @Get('cash-flow-forecast')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: '30 / 60 / 90-day cash flow forecast' })
  async cashFlowForecast(@Query() q: ForecastQueryDto) {
    return ok(await this.forecastService.forecast(q.days ?? 90));
  }

  @Get('performance')
  @RequirePermission('finance.dashboard', 'read')
  @ApiOperation({ summary: 'Revenue, income and expenses per month / quarter / year' })
  async performance(@Query() q: PerformanceQueryDto) {
    return ok(await this.reports.performance(q));
  }

  @Get('overview')
  @RequirePermission('finance.dashboard', 'read')
  @ApiOperation({ summary: 'Finance dashboard key figures for a period' })
  async overview(@Query() q: DateRangeDto) {
    return ok(await this.reports.financeOverview(q.from, q.to));
  }

  @Get('dashboard')
  @RequirePermission('finance.dashboard', 'read')
  @ApiOperation({ summary: 'Finance dashboard for one of seven period views (this month … overall)' })
  async financeDashboard(@Query() q: DashboardQueryDto) {
    return ok(await this.dashboard.get(q.view ?? 'this_month'));
  }

  @Get('money-flows')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Every payment in and out of company cash, bank and mobile money (one row per payment)' })
  async moneyFlowList(@Query() q: DateRangeDto) {
    return ok(await this.moneyFlows.list(q.from, q.to));
  }

  @Get('trial-balance')
  @RequirePermission('finance.reports', 'read')
  async trialBalance(@Query() q: AsOfDto) {
    return ok(await this.reports.trialBalance(q.asOf));
  }

  // ─── Ledger ───────────────────────────────────────────────────

  @Get('journal')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'General journal — every posting and reversal (audit trail)' })
  async journal(@Query() q: JournalQueryDto) {
    await this.ledger.ensureSynced();
    return ok(
      await this.ledger.journal({
        from: q.from ? new Date(q.from) : undefined,
        to: q.to ? new Date(`${q.to.slice(0, 10)}T23:59:59.999Z`) : undefined,
        sourceType: q.sourceType,
        accountId: q.accountId,
        search: q.search,
        page: q.page ?? 1,
        limit: q.limit ?? 50,
      }),
    );
  }

  @Get('accounts')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Chart of accounts with current balances' })
  async accounts(@Query() q: AsOfDto) {
    await this.ledger.ensureSynced();
    const asOf = q.asOf ? new Date(`${q.asOf.slice(0, 10)}T23:59:59.999Z`) : new Date();
    return ok(await this.ledger.accountBalances(asOf));
  }

  @Post('sync')
  @RequirePermission('finance.reports', 'read')
  @ApiOperation({ summary: 'Force a full ledger re-sync (idempotent)' })
  async sync() {
    return ok(await this.syncService.ensureSynced(true), 'Ledger synchronised');
  }

  @Get('manual-journals')
  @RequirePermission('finance.reports', 'read')
  async manualJournals() {
    return ok(await this.journals.list());
  }

  @Get('manual-journals/accounts')
  @RequirePermission('finance.reports', 'read')
  async journalAccounts() {
    return ok(await this.journals.accounts());
  }

  @Post('manual-journals')
  @RequirePermission('finance.settings', 'write')
  @ApiOperation({ summary: 'Post a balanced manual journal (opening balances, corrections)' })
  async createJournal(@Body() dto: CreateManualJournalDto, @CurrentUser() user: JwtPayload) {
    const data = await this.journals.create(dto, { userId: user.sub, userEmail: user.email });
    return { data, message: 'Journal posted', statusCode: HttpStatus.CREATED };
  }

  @Delete('manual-journals/:id')
  @RequirePermission('finance.settings', 'write')
  async deleteJournal(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return ok(await this.journals.remove(id, { userId: user.sub, userEmail: user.email }));
  }

  // ─── VAT & Tax portal ─────────────────────────────────────────

  @Get('vat')
  @RequirePermission('finance.tax', 'read')
  @ApiOperation({ summary: 'VAT portal: taxable sales, output/input VAT, net payable, paid, outstanding' })
  async vatPortal(@Query() q: VatQueryDto) {
    return ok(await this.vat.portal(q.from, q.to, q.granularity ?? 'month'));
  }

  @Get('vat/transactions')
  @RequirePermission('finance.tax', 'read')
  async vatTransactions(@Query() q: DateRangeDto) {
    return ok(await this.vat.transactions(q.from, q.to));
  }

  @Get('vat/payments')
  @RequirePermission('finance.tax', 'read')
  async vatPayments(@Query() q: DateRangeDto) {
    return ok(await this.vat.payments(q.from, q.to));
  }

  @Get('vat/export')
  @RequirePermission('finance.tax', 'read')
  @ApiOperation({ summary: 'Export VAT reports as CSV' })
  async vatExport(@Query() q: VatExportQueryDto, @Res() res: Response) {
    const csv = await this.vat.exportCsv(q.kind, q.from, q.to, q.granularity ?? 'month');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="CDY-VAT-${q.kind}-${(q.from ?? '').slice(0, 10)}-${(q.to ?? '').slice(0, 10)}.csv"`);
    res.send(`\uFEFF${csv}`);
  }

  // ─── Fixed asset register ─────────────────────────────────────

  @Get('assets')
  @RequirePermission('finance.expenses', 'read')
  async listAssets(@Query('category') category?: AssetCategory, @Query('status') status?: AssetStatus) {
    return ok(await this.assets.list({ category, status }));
  }

  @Get('assets/:id')
  @RequirePermission('finance.expenses', 'read')
  async getAsset(@Param('id') id: string) {
    return ok(await this.assets.get(id));
  }

  @Post('assets')
  @RequirePermission('finance.expenses', 'write')
  async createAsset(@Body() dto: CreateFixedAssetDto, @CurrentUser() user: JwtPayload) {
    const data = await this.assets.create(dto, { userId: user.sub, userEmail: user.email });
    return { data, message: 'Asset registered', statusCode: HttpStatus.CREATED };
  }

  @Patch('assets/:id')
  @RequirePermission('finance.expenses', 'write')
  async updateAsset(@Param('id') id: string, @Body() dto: UpdateFixedAssetDto, @CurrentUser() user: JwtPayload) {
    return ok(await this.assets.update(id, dto, { userId: user.sub, userEmail: user.email }));
  }

  @Post('assets/:id/dispose')
  @RequirePermission('finance.expenses', 'write')
  async disposeAsset(@Param('id') id: string, @Body() dto: DisposeFixedAssetDto, @CurrentUser() user: JwtPayload) {
    return ok(await this.assets.dispose(id, dto, { userId: user.sub, userEmail: user.email }));
  }

  @Delete('assets/:id')
  @RequirePermission('finance.expenses', 'write')
  async deleteAsset(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return ok(await this.assets.remove(id, { userId: user.sub, userEmail: user.email }));
  }
}
