import { BadRequestException, Injectable } from '@nestjs/common';
import { PipelineStage } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export const ACTIVE_PIPELINE_STAGES: PipelineStage[] = [
  PipelineStage.NEW,
  PipelineStage.CONTACTED,
  PipelineStage.PROPOSAL_SENT,
  PipelineStage.NEGOTIATION,
];

export type PipelineGranularity = 'month' | 'quarter' | 'year';

export interface PipelineFilters {
  /** YYYY-MM, inclusive. Defaults to 11 months before `to`. */
  from?: string;
  /** YYYY-MM, inclusive. Defaults to the current month. */
  to?: string;
  granularity?: PipelineGranularity;
  /** User id of the salesperson (Lead.assignedTo). */
  salespersonId?: string;
  /** Only count opportunities that were in this stage at period end. */
  stage?: PipelineStage;
}

export interface PipelinePeriodRow {
  period: string;
  label: string;
  from: string;
  to: string;
  /** Value of opportunities CREATED in the period that were in an active
   *  stage at period end (or now, for the current period). Won / lost /
   *  cancelled are excluded. Starts from zero every period. */
  pipelineValue: number;
  /** Opportunities created in the period (all outcomes). */
  opportunities: number;
  activeOpportunities: number;
  /** Deals moved to Closed Won during the period (any creation month). */
  won: number;
  wonValue: number;
  /** Deals moved to Closed Lost during the period. */
  lost: number;
  lostValue: number;
  /** won ÷ (won + lost) × 100 for deals closed in the period. */
  conversionRate: number;
  byStage: Record<string, { count: number; value: number }>;
  bySalesperson: Array<{ salespersonId: string | null; name: string; pipelineValue: number; opportunities: number; won: number; wonValue: number }>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Monthly CRM pipeline value.
 *
 * Each period only counts opportunities created in that period, so the
 * pipeline resets to zero at the start of every month. The stage of each
 * opportunity is reconstructed as at the period end from
 * PipelineStageHistory, so past months keep their value (history is
 * preserved) even after the deals later move.
 */
@Injectable()
export class PipelineMonthlyService {
  constructor(private readonly prisma: PrismaService) {}

  private parseMonth(v: string, name: string): { y: number; m: number } {
    if (!/^\d{4}-\d{2}$/.test(v)) throw new BadRequestException(`${name} must be YYYY-MM`);
    const [y, m] = v.split('-').map(Number);
    if (m < 1 || m > 12) throw new BadRequestException(`${name} must be YYYY-MM`);
    return { y, m };
  }

  private periods(fromM: { y: number; m: number }, toM: { y: number; m: number }, g: PipelineGranularity) {
    const out: Array<{ key: string; label: string; start: Date; end: Date }> = [];
    let y = fromM.y;
    let m = fromM.m;
    if (g === 'quarter') m = Math.floor((m - 1) / 3) * 3 + 1;
    if (g === 'year') m = 1;
    const step = g === 'month' ? 1 : g === 'quarter' ? 3 : 12;
    const last = Date.UTC(toM.y, toM.m, 0, 23, 59, 59, 999);
    while (Date.UTC(y, m - 1, 1) <= last && out.length < 240) {
      const start = new Date(Date.UTC(y, m - 1, 1));
      const end = new Date(Date.UTC(y, m - 1 + step, 0, 23, 59, 59, 999));
      const key =
        g === 'month' ? `${y}-${String(m).padStart(2, '0')}` : g === 'quarter' ? `${y}-Q${Math.ceil(m / 3)}` : `${y}`;
      const label = g === 'month' ? `${MONTHS[m - 1]} ${y}` : g === 'quarter' ? `Q${Math.ceil(m / 3)} ${y}` : `${y}`;
      out.push({ key, label, start, end });
      m += step;
      while (m > 12) {
        m -= 12;
        y += 1;
      }
    }
    return out;
  }

  async report(filters: PipelineFilters = {}) {
    const now = new Date();
    const granularity = filters.granularity ?? 'month';
    const toM = filters.to
      ? this.parseMonth(filters.to, 'to')
      : { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1 };
    const fromM = filters.from
      ? this.parseMonth(filters.from, 'from')
      : (() => {
          const d = new Date(Date.UTC(toM.y, toM.m - 12, 1));
          return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
        })();
    const periods = this.periods(fromM, toM, granularity);
    if (periods.length === 0) throw new BadRequestException('from must be before to');
    const rangeStart = periods[0].start;
    const rangeEnd = periods[periods.length - 1].end;

    const sp = filters.salespersonId ? { assignedTo: filters.salespersonId } : {};

    // Leads created in range (cohorts) + leads closed in range (won/lost).
    const [created, closedMoves] = await Promise.all([
      this.prisma.lead.findMany({
        where: { deletedAt: null, createdAt: { gte: rangeStart, lte: rangeEnd }, ...sp },
        select: { id: true, estimatedValue: true, stage: true, assignedTo: true, createdAt: true },
      }),
      this.prisma.pipelineStageHistory.findMany({
        where: {
          toStage: { in: [PipelineStage.CLOSED_WON, PipelineStage.CLOSED_LOST] },
          movedAt: { gte: rangeStart, lte: rangeEnd },
        },
        select: { leadId: true, toStage: true, movedAt: true },
        orderBy: { movedAt: 'asc' },
      }),
    ]);

    const history = await this.prisma.pipelineStageHistory.findMany({
      where: { leadId: { in: created.map((l) => l.id) } },
      select: { leadId: true, fromStage: true, toStage: true, movedAt: true },
      orderBy: { movedAt: 'asc' },
    });
    const histByLead = new Map<string, typeof history>();
    for (const h of history) {
      const list = histByLead.get(h.leadId) ?? [];
      list.push(h);
      histByLead.set(h.leadId, list);
    }
    const stageAt = (lead: (typeof created)[number], at: Date): PipelineStage => {
      const hs = histByLead.get(lead.id) ?? [];
      let stage: PipelineStage | null = null;
      for (const h of hs) {
        if (h.movedAt.getTime() <= at.getTime()) stage = h.toStage;
        else {
          if (stage === null) stage = h.fromStage ?? PipelineStage.NEW;
          break;
        }
      }
      return stage ?? lead.stage;
    };

    // Closed deals (won / lost) — need lead value + salesperson.
    const closedLeadIds = [...new Set(closedMoves.map((c) => c.leadId))];
    const closedLeads = await this.prisma.lead.findMany({
      where: { id: { in: closedLeadIds }, deletedAt: null, ...sp },
      select: { id: true, estimatedValue: true, assignedTo: true, stage: true },
    });
    const closedById = new Map(closedLeads.map((l) => [l.id, l]));
    // A deal can be re-opened; count only its last close move per period.
    const lastClose = new Map<string, (typeof closedMoves)[number]>();
    for (const c of closedMoves) {
      const p = periods.find((x) => c.movedAt >= x.start && c.movedAt <= x.end);
      if (!p) continue;
      lastClose.set(`${p.key}:${c.leadId}`, c);
    }

    const salesIds = [
      ...new Set([...created.map((l) => l.assignedTo), ...closedLeads.map((l) => l.assignedTo)].filter(Boolean)),
    ] as string[];
    const users = await this.prisma.user.findMany({
      where: { id: { in: salesIds } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameOf = (id: string | null) => {
      if (!id) return 'Unassigned';
      const u = users.find((x) => x.id === id);
      return u ? `${u.firstName} ${u.lastName}`.trim() : 'Unknown';
    };

    const rows: PipelinePeriodRow[] = periods.map((p) => {
      const asOf = p.end.getTime() > now.getTime() ? now : p.end;
      const cohort = created.filter((l) => l.createdAt >= p.start && l.createdAt <= p.end);
      const byStage: Record<string, { count: number; value: number }> = {};
      for (const s of Object.values(PipelineStage)) byStage[s] = { count: 0, value: 0 };
      const spMap = new Map<string, PipelinePeriodRow['bySalesperson'][number]>();
      const spRow = (id: string | null) => {
        const k = id ?? '__none__';
        let r = spMap.get(k);
        if (!r) {
          r = { salespersonId: id, name: nameOf(id), pipelineValue: 0, opportunities: 0, won: 0, wonValue: 0 };
          spMap.set(k, r);
        }
        return r;
      };

      let pipelineValue = 0;
      let opportunities = 0;
      let active = 0;
      for (const l of cohort) {
        const stage = stageAt(l, asOf);
        if (filters.stage && stage !== filters.stage) continue;
        const v = Number(l.estimatedValue ?? 0);
        opportunities += 1;
        byStage[stage].count += 1;
        byStage[stage].value = r2(byStage[stage].value + v);
        const s = spRow(l.assignedTo);
        s.opportunities += 1;
        if (ACTIVE_PIPELINE_STAGES.includes(stage)) {
          active += 1;
          pipelineValue += v;
          s.pipelineValue = r2(s.pipelineValue + v);
        }
      }

      let won = 0;
      let wonValue = 0;
      let lost = 0;
      let lostValue = 0;
      for (const [key, c] of lastClose) {
        if (!key.startsWith(`${p.key}:`)) continue;
        const lead = closedById.get(c.leadId);
        if (!lead) continue;
        if (filters.stage && filters.stage !== c.toStage) continue;
        const v = Number(lead.estimatedValue ?? 0);
        if (c.toStage === PipelineStage.CLOSED_WON) {
          won += 1;
          wonValue += v;
          const s = spRow(lead.assignedTo);
          s.won += 1;
          s.wonValue = r2(s.wonValue + v);
        } else {
          lost += 1;
          lostValue += v;
        }
      }

      return {
        period: p.key,
        label: p.label,
        from: p.start.toISOString(),
        to: p.end.toISOString(),
        pipelineValue: r2(pipelineValue),
        opportunities,
        activeOpportunities: active,
        won,
        wonValue: r2(wonValue),
        lost,
        lostValue: r2(lostValue),
        conversionRate: won + lost > 0 ? r2((won / (won + lost)) * 100) : 0,
        byStage,
        bySalesperson: [...spMap.values()].sort((a, b) => b.pipelineValue - a.pipelineValue),
      };
    });

    const totals = rows.reduce(
      (t, r) => ({
        opportunities: t.opportunities + r.opportunities,
        won: t.won + r.won,
        wonValue: r2(t.wonValue + r.wonValue),
        lost: t.lost + r.lost,
        lostValue: r2(t.lostValue + r.lostValue),
      }),
      { opportunities: 0, won: 0, wonValue: 0, lost: 0, lostValue: 0 },
    );

    return {
      granularity,
      from: rangeStart.toISOString(),
      to: rangeEnd.toISOString(),
      filters: { salespersonId: filters.salespersonId ?? null, stage: filters.stage ?? null },
      note:
        'Pipeline value counts only opportunities created in each period that were in an active stage ' +
        '(New, Contacted, Proposal Sent, Negotiation) at period end. Won and lost deals are tracked separately. ' +
        'Values are summed as entered on each lead, without currency conversion.',
      periods: rows,
      totals: {
        ...totals,
        conversionRate: totals.won + totals.lost > 0 ? r2((totals.won / (totals.won + totals.lost)) * 100) : 0,
      },
    };
  }

  /** Current-month pipeline figures for the CRM / CEO dashboards. */
  async currentMonth(salespersonId?: string) {
    const now = new Date();
    const key = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const r = await this.report({ from: key, to: key, salespersonId });
    return r.periods[0];
  }
}
