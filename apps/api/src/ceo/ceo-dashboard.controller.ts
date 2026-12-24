import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { CeoDashboardService } from './ceo-dashboard.service';
import { CeoOverviewService, CeoPeriod } from './ceo-overview.service';
import { CacheService } from '../cache/cache.service';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { CacheKeys, CacheTTL } from '../common/cache-keys';
import { DashboardService } from '../accounting/dashboard.service';
import { DashboardQueryDto } from '../accounting/dto/accounting.dto';

@Controller('ceo')
export class CeoDashboardController {
  constructor(
    private readonly ceoDashboardService: CeoDashboardService,
    private readonly cacheService: CacheService,
    private readonly ceoOverviewService: CeoOverviewService,
    private readonly financeDashboard: DashboardService,
  ) {}

  /** The finance dashboard (seven period views), for CEO-dashboard users. */
  @Get('finance-dashboard')
  @RequirePermission('ceo.dashboard', 'read')
  async getFinanceDashboard(@Query() q: DashboardQueryDto) {
    const data = await this.financeDashboard.get(q.view ?? 'this_month');
    return { data, message: 'OK', statusCode: 200 };
  }

  /**
   * Integrated CEO overview: finance (from the central ledger), sales / CRM,
   * graphs and payroll for a period. period = current_month | previous_month |
   * current_quarter | previous_quarter | current_year | custom (with from/to).
   */
  @Get('overview')
  @RequirePermission('ceo.dashboard', 'read')
  async getOverview(
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const allowed: CeoPeriod[] = ['current_month', 'previous_month', 'current_quarter', 'previous_quarter', 'current_year', 'custom'];
    const p = (period ?? 'current_month') as CeoPeriod;
    if (!allowed.includes(p)) throw new BadRequestException(`period must be one of ${allowed.join(', ')}`);
    const key = `${CacheKeys.CEO_SUMMARY}:overview:${p}:${p === 'custom' ? `${from}:${to}` : ''}`;
    const cached = await this.cacheService.get<Awaited<ReturnType<CeoOverviewService['overview']>>>(key);
    if (cached) return { data: cached, message: 'OK', statusCode: 200 };
    const data = await this.ceoOverviewService.overview(p, from, to);
    await this.cacheService.set(key, data, CacheTTL.CEO_SUMMARY);
    return { data, message: 'OK', statusCode: 200 };
  }

  @Get('summary')
  @RequirePermission('ceo.dashboard', 'read')
  async getSummary() {
    const cached = await this.cacheService.get<Awaited<ReturnType<CeoDashboardService['getFullSummary']>>>(CacheKeys.CEO_SUMMARY);
    if (cached) return { data: cached, message: 'OK', statusCode: 200 };

    const data = await this.ceoDashboardService.getFullSummary();
    await this.cacheService.set(CacheKeys.CEO_SUMMARY, data, CacheTTL.CEO_SUMMARY);
    return { data, message: 'OK', statusCode: 200 };
  }
}
