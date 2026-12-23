import { BadRequestException, Injectable } from '@nestjs/common';
import { PayrollStatus, PipelineStage } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingReportsService } from '../accounting/accounting-reports.service';
import { PipelineMonthlyService } from '../crm/reports/pipeline-monthly.service';

export type CeoPeriod =
  | 'current_month'
  | 'previous_month'
  | 'current_quarter'
  | 'previous_quarter'
  | 'current_year'
  | 'custom';

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

/**
 * CEO overview: every figure is pulled from the finance ledger, payroll and
 * CRM modules for the selected period. Nothing is entered manually.
 */
@Injectable()
export class CeoOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: AccountingReportsService,
    private readonly pipeline: PipelineMonthlyService,
  ) {}

  resolvePeriod(period: CeoPeriod = 'current_month', fromInput?: string, toInput?: string) {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const q = Math.floor(m / 3);
    const range = (fy: number, fm: number, ty: number, tm: number) => ({
      from: new Date(Date.UTC(fy, fm, 1)),
      to: new Date(Date.UTC(ty, tm + 1, 0, 23, 59, 59, 999)),
    });
    let r: { from: Date; to: Date };
    switch (period) {
      case 'previous_month':
        r = range(y, m - 1, y, m - 1);
        break;
      case 'current_quarter':
        r = range(y, q * 3, y, q * 3 + 2);
        break;
      case 'previous_quarter':
        r = range(y, (q - 1) * 3, y, (q - 1) * 3 + 2);
        break;
      case 'current_year':
        r = range(y, 0, y, 11);
        break;
      case 'custom': {
        if (!fromInput || !toInput) throw new BadRequestException('from and to are required for a custom period');
        const from = new Date(fromInput);
        const to = new Date(toInput);
        if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
          throw new BadRequestException('Invalid custom date range');
        }
        r = {
          from: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())),
          to: new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate(), 23, 59, 59, 999)),
        };
        break;
      }
      default:
        r = range(y, m, y, m);
    }
    // Normalise Date.UTC month overflow (e.g. month -1).
    return { period, from: new Date(r.from.getTime()), to: new Date(r.to.getTime()) };
  }

  async overview(period: CeoPeriod = 'current_month', fromInput?: string, toInput?: string) {
    const { from, to } = this.resolvePeriod(period, fromInput, toInput);
    const now = new Date();
    const effectiveTo = to > now ? now : to;

    // Trailing 12 months ending at the period end, for the graphs.
    const graphFrom = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 11, 1));

    const [finance, pipelinePeriod, pipelineGraph, currentMonth, crmCounts, clientRows, payrollRuns, performance] =
      await Promise.all([
        this.reports.financeOverview(from.toISOString(), to.toISOString()),
        this.pipeline.report({ from: monthKey(from), to: monthKey(to), granularity: 'month' }),
        this.pipeline.report({ from: monthKey(graphFrom), to: monthKey(to), granularity: 'month' }),
        this.pipeline.currentMonth(),
        Promise.all([
          this.prisma.lead.count({ where: { deletedAt: null, createdAt: { gte: from, lte: to } } }),
          this.prisma.client.count({ where: { deletedAt: null, createdAt: { gte: from, lte: to } } }),
          this.prisma.lead.count({
            where: {
              deletedAt: null,
              stage: { notIn: [PipelineStage.CLOSED_WON, PipelineStage.CLOSED_LOST] },
            },
          }),
        ]),
        this.prisma.client.findMany({
          where: { deletedAt: null, createdAt: { gte: graphFrom, lte: to } },
          select: { createdAt: true },
        }),
        this.prisma.payrollRun.findMany({
          where: { month: { gte: monthKey(graphFrom), lte: monthKey(to) } },
          select: {
            month: true,
            status: true,
            lineItems: { select: { grossPay: true, netPay: true, advanceRecovery: true } },
          },
        }),
        this.reports.performance({ from: graphFrom.toISOString(), to: to.toISOString(), granularity: 'month' }),
      ]);
    const [newLeads, newClients, activeOpportunities] = crmCounts;

    // Months of the graph window.
    const months: Array<{ key: string; label: string }> = [];
    for (let d = new Date(graphFrom); d <= to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
      months.push({ key: monthKey(d), label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` });
    }

    const clientAcquisition = months.map((mo) => ({
      period: mo.key,
      label: mo.label,
      newClients: clientRows.filter((c) => monthKey(c.createdAt) === mo.key).length,
    }));

    const payrollMonthly = months.map((mo) => {
      const items = payrollRuns
        .filter((r) => r.month === mo.key && r.status !== PayrollStatus.DRAFT)
        .flatMap((r) => r.lineItems);
      return {
        period: mo.key,
        label: mo.label,
        gross: r2(items.reduce((s, i) => s + Number(i.grossPay), 0)),
        net: r2(items.reduce((s, i) => s + Number(i.netPay), 0)),
        advanceRecoveries: r2(items.reduce((s, i) => s + Number(i.advanceRecovery), 0)),
        employees: items.length,
      };
    });

    const t = pipelinePeriod.totals;
    const periodPipelineValue = r2(pipelinePeriod.periods.reduce((s, p) => s + p.pipelineValue, 0));

    return {
      period: { key: period, from: from.toISOString(), to: to.toISOString(), asOf: effectiveTo.toISOString() },
      finance,
      sales: {
        currentMonthPipelineValue: currentMonth.pipelineValue,
        currentMonthOpportunities: currentMonth.opportunities,
        periodPipelineValue,
        activeOpportunities,
        newLeads,
        newClients,
        opportunitiesCreated: t.opportunities,
        dealsWon: t.won,
        dealsLost: t.lost,
        closedDealValue: t.wonValue,
        conversionRate: t.conversionRate,
      },
      graphs: {
        performance: performance.series,
        pipeline: pipelineGraph.periods.map((p) => ({
          period: p.period,
          label: p.label,
          pipelineValue: p.pipelineValue,
          wonValue: p.wonValue,
          opportunities: p.opportunities,
          won: p.won,
          lost: p.lost,
        })),
        clientAcquisition,
        payroll: payrollMonthly,
      },
      generatedAt: now.toISOString(),
    };
  }
}
