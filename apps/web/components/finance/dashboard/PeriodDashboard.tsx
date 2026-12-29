'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatCurrency } from '@/lib/utils';
import {
  DASHBOARD_VIEWS,
  useFinanceDashboard,
  type DashboardAmount,
  type DashboardFigures,
  type DashboardPeriod,
  type DashboardView,
  type FinanceDashboardData,
} from '@/hooks/useAccounting';

/*
 * Finance dashboard in seven period views. Three layouts:
 *  - single  (this month / quarter / year): one period vs the one before
 *  - series  (monthly / quarterly / annually): periods side by side
 *  - overall (since the books start): totals, where money came from and went
 * Every card carries a one-line explanation of what it counts.
 */

const BLUE = '#60A5FA';
const ORANGE = '#FB923C';

const money = (n: number) => formatCurrency(n);
const compact = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1_000_000) return `${s}${(a / 1_000_000).toFixed(2)}M`;
  if (a >= 1_000) return `${s}${Math.round(a / 1_000)}k`;
  return `${s}${Math.round(a)}`;
};
const pctText = (n: number | null) => (n === null ? '—' : `${n >= 0 ? '' : '−'}${Math.abs(n).toFixed(1)}%`);
const unitWord = { month: 'month', quarter: 'quarter', year: 'year' } as const;

// ─── Building blocks ────────────────────────────────────────────────

function Card({
  label,
  value,
  tone,
  sub,
  extra,
  explain,
}: {
  label: string;
  value: string;
  tone?: 'bad' | 'good';
  sub?: React.ReactNode;
  extra?: React.ReactNode;
  explain: string;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-4">
      <p className="text-xs text-cdy-muted">{label}</p>
      <p
        className={`font-mono text-xl font-semibold ${
          tone === 'bad' ? 'text-orange-300' : tone === 'good' ? 'text-blue-300' : 'text-cdy-white'
        }`}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-cdy-muted">{sub}</p>}
      {extra && <p className="text-xs text-orange-300">{extra}</p>}
      <p className="mt-1 border-t border-cdy-navy-border pt-2 text-xs leading-relaxed text-cdy-muted">{explain}</p>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }): JSX.Element {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-cdy-muted">
        {title} {hint && <span className="font-normal">({hint})</span>}
      </h3>
      {children}
    </section>
  );
}

function Grid({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

/** Change vs the previous period, coloured by whether it is good news. */
function Delta({
  cur,
  prev,
  label,
  higherIsBetter = true,
  absolute = false,
}: {
  cur: number;
  prev: number;
  label: string;
  higherIsBetter?: boolean;
  absolute?: boolean;
}): JSX.Element {
  const diff = cur - prev;
  const up = diff >= 0;
  const good = up === higherIsBetter;
  const text = absolute
    ? `${up ? '▲' : '▼'} ${compact(Math.abs(diff))}`
    : prev === 0
      ? 'new'
      : `${up ? '▲' : '▼'} ${Math.abs((cur / prev - 1) * 100).toFixed(1)}%`;
  return (
    <>
      <span className={`font-semibold ${good ? 'text-blue-300' : 'text-orange-300'}`}>{text}</span> {label}{' '}
      {money(prev)}
    </>
  );
}

function Bars({ title, explain, rows, color, limit }: { title: string; explain: string; rows: DashboardAmount[]; color: string; limit?: number }): JSX.Element {
  let shown = rows;
  if (limit && rows.length > limit) {
    const rest = rows.slice(limit - 1);
    shown = [
      ...rows.slice(0, limit - 1),
      { label: `${rest.length} others`, amount: rest.reduce((s, r) => s + r.amount, 0) },
    ];
  }
  const max = Math.max(...shown.map((r) => r.amount), 1);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-4">
      <div>
        <h3 className="text-sm font-semibold text-cdy-white">{title}</h3>
        <p className="mt-0.5 text-xs text-cdy-muted">{explain}</p>
      </div>
      {shown.length === 0 && <p className="text-xs text-cdy-muted">Nothing recorded in this period.</p>}
      {shown.map((r) => (
        <div key={r.label} className="space-y-1">
          <div className="flex justify-between gap-2 text-xs">
            <span className="truncate text-cdy-white">{r.label}</span>
            <span className="font-mono text-cdy-muted">{money(r.amount)}</span>
          </div>
          <div className="h-2 rounded bg-cdy-navy">
            <div
              className="h-2 rounded"
              style={{ width: `${Math.max(2, (Math.max(r.amount, 0) / max) * 100)}%`, backgroundColor: color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function Trend({ periods, unit, title }: { periods: DashboardPeriod[]; unit: string; title: string }): JSX.Element {
  const max = Math.max(...periods.flatMap((p) => [p.revenue, p.costs + p.badDebts]), 1);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-cdy-white">{title}</h3>
        <p className="flex items-center gap-3 text-xs text-cdy-muted">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: BLUE }} /> Revenue
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ORANGE }} /> Running costs + bad debts
          </span>
        </p>
      </div>
      <p className="text-xs text-cdy-muted">
        Each pair of bars is one {unit}. Where orange is taller, that {unit} made a loss; the number under it is the
        profit.
      </p>
      <div className="flex h-48 items-end gap-2 border-b border-cdy-navy-border">
        {periods.map((p) => (
          <div key={p.key} className="flex h-full flex-1 items-end justify-center gap-0.5">
            <div
              title={`Revenue ${money(p.revenue)}`}
              className="w-2/5 max-w-[28px] rounded-t"
              style={{ height: `${Math.max(1, (Math.max(p.revenue, 0) / max) * 100)}%`, backgroundColor: BLUE }}
            />
            <div
              title={`Running costs ${money(p.costs)} + bad debts ${money(p.badDebts)}`}
              className="w-2/5 max-w-[28px] rounded-t"
              style={{ height: `${Math.max(1, (Math.max(p.costs + p.badDebts, 0) / max) * 100)}%`, backgroundColor: ORANGE }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        {periods.map((p) => (
          <div key={p.key} className="flex flex-1 flex-col items-center gap-0.5 text-center">
            <span className="text-[11px] text-cdy-muted">
              {p.label}
              {p.partial ? '*' : ''}
            </span>
            <span className={`text-[11px] font-semibold ${p.profit >= 0 ? 'text-blue-300' : 'text-orange-300'}`}>
              {p.profit >= 0 ? '+' : ''}
              {compact(p.profit)}
            </span>
          </div>
        ))}
      </div>
      {periods.some((p) => p.partial) && <p className="text-[11px] text-cdy-muted">* part {unit} only</p>}
    </div>
  );
}

function Attention({ alerts }: { alerts: FinanceDashboardData['alerts'] }): JSX.Element {
  return (
    <div className="space-y-3 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-4">
      <div>
        <h3 className="text-sm font-semibold text-cdy-white">Needs attention</h3>
        <p className="mt-0.5 text-xs text-cdy-muted">
          Problems in the records for this period that change the numbers above, or need someone to act.
        </p>
      </div>
      {alerts.length === 0 && <p className="text-sm text-cdy-muted">Nothing needs attention.</p>}
      {alerts.map((a) => (
        <div key={a.title} className="flex items-start gap-3 text-sm">
          <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-cdy-red" aria-hidden="true" />
          <p>
            <span className="font-medium text-cdy-white">{a.title}</span>{' '}
            <span className="text-cdy-muted">{a.text}</span>{' '}
            {a.href && (
              <Link href={a.href} className="text-blue-300 underline hover:text-blue-200">
                Open
              </Link>
            )}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Sections shared by the layouts ─────────────────────────────────

function ProfitCards({ d, compare }: { d: FinanceDashboardData; compare: boolean }): JSX.Element {
  const c = d.current;
  const p = compare ? d.previous : null;
  const pl = d.previousLabel ?? '';
  return (
    <Section title="Did we make money?" hint="earned when invoiced, cost when incurred">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Card
          label="Revenue"
          value={money(c.revenue)}
          sub={p ? <Delta cur={c.revenue} prev={p.revenue} label={pl} /> : 'Services billed, excl. VAT'}
          explain="Work we billed: invoices sent (excl. VAT) minus credit notes, plus other business income. Counted when invoiced, even if not yet paid."
        />
        <Card
          label="Bad debts"
          value={money(c.badDebts)}
          tone={c.badDebts > 0 ? 'bad' : undefined}
          sub={p ? <Delta cur={c.badDebts} prev={p.badDebts} label={pl} higherIsBetter={false} absolute /> : 'Invoices written off'}
          explain="Invoices we billed but will never be paid. Taken off revenue before profit; not part of running costs."
        />
        <Card
          label="Running costs"
          value={money(c.costs)}
          sub={p ? <Delta cur={c.costs} prev={p.costs} label={pl} higherIsBetter={false} /> : 'Payroll, suppliers, rent, office…'}
          extra={
            Math.abs(c.costs - c.costsPaid) > 1
              ? `Paid in cash in this period: ${money(c.costsPaid)}`
              : undefined
          }
          explain="What it cost to run the business: expenses, bills, salaries, depreciation. Loan repayments, reserve deposits and salary advances are not costs."
        />
        <Card
          label="Net income (profit)"
          value={money(c.profit)}
          tone={c.profit < 0 ? 'bad' : 'good'}
          sub={p ? <Delta cur={c.profit} prev={p.profit} label={pl} absolute /> : 'Revenue − bad debts − running costs'}
          explain="Revenue minus bad debts minus running costs. Negative means we spent more than we earned. Before income tax."
        />
        <Card
          label="Margin"
          value={pctText(c.margin)}
          tone={c.margin !== null && c.margin < 0 ? 'bad' : undefined}
          sub={p ? `${pl}: ${pctText(p.margin)}` : 'Profit ÷ revenue'}
          explain="How many francs of profit we keep from every 100 we bill."
        />
      </div>
    </Section>
  );
}

function CashCards({ d, compare }: { d: FinanceDashboardData; compare: boolean }): JSX.Element {
  const c = d.current;
  const p = compare ? d.previous : null;
  const parts = [
    c.loansIn ? `loans ${compact(c.loansIn)}` : '',
    c.fromReserve ? `from reserve ${compact(c.fromReserve)}` : '',
  ].filter(Boolean);
  return (
    <Section title="Where did the cash go?" hint="money that actually moved">
      <Grid>
        <Card
          label="Cash in"
          value={money(c.cashIn)}
          sub={parts.length ? `incl. ${parts.join(' · ')}` : 'All from clients & business'}
          explain="All money that came into company accounts: client payments, other income, loans and money taken back from the reserve."
        />
        <Card
          label="Cash out"
          value={money(c.cashOut)}
          sub={p ? `${d.previousLabel}: ${money(p.cashOut)}` : undefined}
          extra={c.unrecordedOut > 0 ? `${money(c.unrecordedOut)} has no bank account recorded` : undefined}
          explain="All money that left company accounts: costs paid, loan repayments, money put into the reserve, refunds and salary advances."
        />
        <Card
          label="Net cash"
          value={money(c.netCash)}
          tone={c.netCash < 0 ? 'bad' : undefined}
          sub={p ? `${d.previousLabel}: ${money(p.netCash)}` : 'Cash in − cash out'}
          explain="Did our cash go up or down? It can differ from profit, for example when we borrow or invoices are not yet paid."
        />
        <Card
          label="Cash in from clients & business"
          value={money(c.cashFromBusiness)}
          sub="Cash in without loans and reserve"
          explain="The money the business itself brought in. Compare it with running costs paid to see if the business pays for itself."
        />
      </Grid>
    </Section>
  );
}

function BalanceCards({ d }: { d: FinanceDashboardData }): JSX.Element {
  const b = d.balances;
  return (
    <Section title="Who owes whom" hint="balances today, the same in every view">
      <Grid>
        <Card
          label="Clients owe us"
          value={money(b.receivables)}
          extra={b.overdueCount > 0 ? `${b.overdueCount} over 30 days late · ${money(b.overdueAmount)}` : undefined}
          sub={b.overdueCount === 0 ? 'Nothing over 30 days late' : undefined}
          explain="Unpaid amounts on invoices already sent (incl. VAT). Late ones need a follow-up call or a write-off."
        />
        <Card
          label="We owe suppliers"
          value={money(b.payables)}
          sub={b.instalments && b.instalments.owed > 0 ? undefined : 'Unpaid bills'}
          extra={
            b.instalments && b.instalments.owed > 0
              ? `${money(b.instalments.owed)} on instalments${b.instalments.dueSoonCount > 0 ? ` · ${money(b.instalments.dueSoonAmount)} due in 30 days` : ''}`
              : undefined
          }
          explain="Supplier bills we have received but not yet paid, incl. what is left on purchases paid in instalments."
        />
        <Card
          label="Loans to repay"
          value={money(b.loans)}
          explain="Money the company borrowed and still has to pay back."
        />
        <Card
          label="Cash now · Reserve"
          value={`${money(b.cashNow)} · ${compact(b.reserve)}`}
          tone={b.cashNow < 0 ? 'bad' : undefined}
          sub={b.cashNow < 0 ? 'Negative until opening bank balances are entered' : undefined}
          explain="Cash now = money in the company accounts according to the books. Reserve = money put aside in savings."
        />
      </Grid>
    </Section>
  );
}

function AccountsTable({ d }: { d: FinanceDashboardData }): JSX.Element {
  const accounts = d.balances.accounts ?? [];
  const operating = accounts.filter((a) => a.kind === 'operating');
  const reserve = accounts.filter((a) => a.kind === 'reserve');
  const sum = (xs: typeof accounts) => xs.reduce((s, a) => s + a.balance, 0);
  const unassigned = operating.find((a) => a.unassigned);
  const cell = 'border-b border-cdy-navy-border/50 px-4 py-2.5';
  const num = (n: number) => `${cell} text-right font-mono ${n < 0 ? 'text-orange-300' : 'text-cdy-white'}`;
  const row = (a: (typeof accounts)[number]) => (
    <tr key={a.code}>
      <th scope="row" className={`${cell} text-left font-normal text-cdy-white`}>
        {a.unassigned ? 'Account not recorded' : a.name}
        {a.unassigned && (
          <span className="block text-xs text-cdy-muted">Payments and receipts entered without saying which account</span>
        )}
      </th>
      <td className={num(a.balance)}>{money(a.balance)}</td>
    </tr>
  );
  const sub = (label: string, n: number) => (
    <tr>
      <th scope="row" className="border-b border-cdy-navy-border bg-cdy-navy px-4 py-2.5 text-left font-semibold text-cdy-white">
        {label}
      </th>
      <td className={`border-b border-cdy-navy-border bg-cdy-navy px-4 py-2.5 text-right font-mono font-semibold ${n < 0 ? 'text-orange-300' : 'text-cdy-white'}`}>
        {money(n)}
      </td>
    </tr>
  );
  return (
    <Section title="Account balances" hint="what the books say is in each account today">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="overflow-x-auto rounded-xl border border-cdy-navy-border">
          <table className="w-full border-separate border-spacing-0 bg-cdy-navy-light text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-[68%] border-b border-cdy-navy-border bg-cdy-navy px-4 py-2 text-left text-xs font-semibold text-cdy-muted">
                  Account
                </th>
                <th scope="col" className="w-[32%] border-b border-cdy-navy-border bg-cdy-navy px-4 py-2 text-right text-xs font-semibold text-cdy-muted">
                  Balance (RWF)
                </th>
              </tr>
            </thead>
            <tbody>
              {operating.map(row)}
              {sub('Operating accounts total', sum(operating))}
              {reserve.map(row)}
              {reserve.length === 0 && (
                <tr>
                  <th scope="row" className={`${cell} text-left font-normal text-cdy-white`}>Reserve</th>
                  <td className={num(0)}>{money(0)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>{sub('All company money', sum(accounts))}</tfoot>
          </table>
        </div>
        <div className="space-y-2 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-4 text-xs leading-relaxed text-cdy-muted">
          <p className="text-sm font-semibold text-cdy-white">How to read this</p>
          <p>
            Each balance is money recorded in minus money recorded out of that account, since the books started on{' '}
            {new Date(d.booksStart).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.
          </p>
          <p>
            Operating accounts are the money the business can spend. The reserve is money put aside; it is not counted
            in Cash now.
          </p>
          {unassigned && unassigned.balance !== 0 && (
            <p className="text-orange-300">
              {money(unassigned.balance)} sits in “Account not recorded”. Until those payments are given their real
              account, the bank and cash lines above are not the real balances.
            </p>
          )}
          {sum(operating) < 0 && (
            <p className="text-orange-300">
              A negative total usually means the opening balances (what each account held when the books started)
              were never entered. Enter them in Finance → Settings → Accounts.
            </p>
          )}
        </div>
      </div>
    </Section>
  );
}

function PeriodTable({ d }: { d: FinanceDashboardData }): JSX.Element {
  const t = d.current;
  const cols = ['Period', 'Revenue', 'Bad debts', 'Running costs', 'Net income', 'Margin', 'Cash in', 'of which loans', 'Cash out', 'Net cash'];
  const cells = (p: DashboardFigures) => [
    money(p.revenue),
    money(p.badDebts),
    money(p.costs),
    money(p.profit),
    pctText(p.margin),
    money(p.cashIn),
    money(p.loansIn),
    money(p.cashOut),
    money(p.netCash),
  ];
  const tone = (i: number, p: DashboardFigures) =>
    (i === 3 && p.profit < 0) || (i === 4 && (p.margin ?? 0) < 0) || (i === 8 && p.netCash < 0) ? 'text-orange-300' : 'text-cdy-white';
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-cdy-navy-border">
        <table className="w-full min-w-[1000px] border-separate border-spacing-0 bg-cdy-navy-light text-sm">
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th
                  key={c}
                  scope="col"
                  className={`border-b border-cdy-navy-border bg-cdy-navy px-3 py-2.5 text-xs font-semibold text-cdy-muted ${
                    i === 0 ? 'text-left' : 'text-right'
                  }`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.periods.map((p) => (
              <tr key={p.key}>
                <th scope="row" className="border-b border-cdy-navy-border/50 px-3 py-2.5 text-left font-normal text-cdy-white">
                  {p.label}
                  {p.partial ? '*' : ''}
                </th>
                {cells(p).map((v, i) => (
                  <td key={i} className={`border-b border-cdy-navy-border/50 px-3 py-2.5 text-right font-mono ${tone(i, p)}`}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="bg-cdy-navy px-3 py-2.5 text-left font-semibold text-cdy-white">
                Total
              </th>
              {cells(t).map((v, i) => (
                <td key={i} className={`bg-cdy-navy px-3 py-2.5 text-right font-mono font-semibold ${tone(i, t)}`}>
                  {v}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs leading-relaxed text-cdy-muted">
        Net income = revenue − bad debts − running costs. Cash in includes loans and money taken back from the reserve;
        cash out includes loan repayments and money put into the reserve — that is why cash and profit differ.
        {d.periods.some((p) => p.partial) ? ' * part period only.' : ''}
      </p>
    </div>
  );
}

function SeriesSummary({ d }: { d: FinanceDashboardData }): JSX.Element {
  const unit = unitWord[d.unit];
  const full = d.periods.filter((p) => !p.partial);
  const pool = full.length ? full : d.periods;
  const best = pool.reduce((a, b) => (b.profit > a.profit ? b : a), pool[0]);
  const worst = pool.reduce((a, b) => (b.profit < a.profit ? b : a), pool[0]);
  const avg = (k: 'revenue' | 'costs') => pool.reduce((s, p) => s + p[k], 0) / Math.max(pool.length, 1);
  return (
    <Grid>
      <Card
        label={`Best ${unit}`}
        value={best ? `${best.label} · ${money(best.profit)}` : '—'}
        tone="good"
        sub={best ? `Margin ${pctText(best.margin)}` : undefined}
        explain={`The ${unit} with the highest net income${full.length ? ` (full ${unit}s only)` : ''}.`}
      />
      <Card
        label={`Worst ${unit}`}
        value={worst ? `${worst.label} · ${money(worst.profit)}` : '—'}
        tone={worst && worst.profit < 0 ? 'bad' : undefined}
        sub={worst ? `Running costs ${compact(worst.costs)} vs revenue ${compact(worst.revenue)}` : undefined}
        explain={`The ${unit} with the lowest net income.`}
      />
      <Card
        label={`Average revenue a ${unit}`}
        value={money(avg('revenue'))}
        sub={full.length ? `${full.length} full ${unit}s` : 'Part periods only'}
        explain={`What we bill in a normal ${unit}. Part ${unit}s at the start and today are left out.`}
      />
      <Card
        label={`Average running costs a ${unit}`}
        value={money(avg('costs'))}
        sub={full.length ? `${full.length} full ${unit}s` : 'Part periods only'}
        explain={`What it costs to run the business in a normal ${unit}. Above average revenue means a loss.`}
      />
    </Grid>
  );
}

function MoneyTable({ title, explain, rows, totalLabel }: { title: string; explain: string; rows: DashboardAmount[]; totalLabel: string }): JSX.Element {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <div className="overflow-x-auto rounded-xl border border-cdy-navy-border">
      <table className="w-full border-separate border-spacing-0 bg-cdy-navy-light text-sm">
        <caption className="bg-cdy-navy-light px-4 pb-2 pt-4 text-left">
          <span className="block text-sm font-semibold text-cdy-white">{title}</span>
          <span className="mt-0.5 block text-xs text-cdy-muted">{explain}</span>
        </caption>
        <thead>
          <tr>
            <th scope="col" className="w-[68%] border-b border-cdy-navy-border bg-cdy-navy px-4 py-2 text-left text-xs font-semibold text-cdy-muted">
              What
            </th>
            <th scope="col" className="w-[32%] border-b border-cdy-navy-border bg-cdy-navy px-4 py-2 text-right text-xs font-semibold text-cdy-muted">
              RWF
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="border-b border-cdy-navy-border/50 px-4 py-2.5 text-left font-normal text-cdy-white">
                {r.label}
              </th>
              <td className="border-b border-cdy-navy-border/50 px-4 py-2.5 text-right font-mono text-cdy-white">{money(r.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="bg-cdy-navy px-4 py-2.5 text-left font-semibold text-cdy-white">
              {totalLabel}
            </th>
            <td className="bg-cdy-navy px-4 py-2.5 text-right font-mono font-semibold text-cdy-white">{money(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ─── Layouts ────────────────────────────────────────────────────────

function SingleLayout({ d }: { d: FinanceDashboardData }): JSX.Element {
  const unit = unitWord[d.unit];
  return (
    <>
      <ProfitCards d={d} compare />
      <CashCards d={d} compare />
      <BalanceCards d={d} />
      <AccountsTable d={d} />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Trend periods={d.periods} unit={unit} title={d.view === 'this_year' ? 'Month by month this year' : `Last ${d.periods.length} ${unit}s`} />
        <Bars
          title="Running costs by category"
          explain="Where this period's running costs went, biggest first."
          rows={d.costsByCategory}
          color={ORANGE}
          limit={7}
        />
        <Bars
          title="Revenue by client (top 6)"
          explain="The clients we billed the most in this period."
          rows={d.revenueByClient.slice(0, 6)}
          color={BLUE}
        />
      </div>
      <Attention alerts={d.alerts} />
    </>
  );
}

function SeriesLayout({ d }: { d: FinanceDashboardData }): JSX.Element {
  const unit = unitWord[d.unit];
  return (
    <>
      <SeriesSummary d={d} />
      <Trend periods={d.periods} unit={unit} title={`Revenue vs costs, ${unit} by ${unit}`} />
      <Section title={`One row per ${unit}`} hint="all amounts RWF">
        <PeriodTable d={d} />
      </Section>
      <AccountsTable d={d} />
      <Attention alerts={d.alerts} />
    </>
  );
}

function OverallLayout({ d }: { d: FinanceDashboardData }): JSX.Element {
  return (
    <>
      <ProfitCards d={d} compare={false} />
      <CashCards d={d} compare={false} />
      <BalanceCards d={d} />
      <AccountsTable d={d} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <MoneyTable
          title="Money in since the books start"
          explain="All money received, by where it came from. Loans and the reserve are cash, not income."
          rows={d.moneyIn}
          totalLabel="Total cash in"
        />
        <MoneyTable
          title="Money out since the books start"
          explain="All money paid out, by what it was for. Only running costs are costs; the rest is cash moving."
          rows={d.moneyOut}
          totalLabel="Total cash out"
        />
      </div>
      <Trend periods={d.periods} unit="month" title="Month by month" />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Bars
          title="All running costs by category"
          explain="Where all running costs went since the books start."
          rows={d.costsByCategory}
          color={ORANGE}
        />
        <Bars
          title="Revenue by type"
          explain="Retainers vs one-off projects vs software. Retainers are the steady, predictable part."
          rows={d.revenueByType}
          color={BLUE}
        />
        <Bars
          title="Top clients"
          explain="The clients we billed the most since the books start."
          rows={d.revenueByClient.slice(0, 8)}
          color={BLUE}
        />
      </div>
      <Attention alerts={d.alerts} />
    </>
  );
}

// ─── Page section ───────────────────────────────────────────────────

export function PeriodDashboard({ source = 'finance' }: { source?: 'finance' | 'ceo' }): JSX.Element {
  const [view, setView] = useState<DashboardView>('this_month');
  const { data, isLoading, isError, refetch, isFetching } = useFinanceDashboard(view, source);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-cdy-red">Finance dashboard</p>
          <h2 className="text-2xl font-bold text-cdy-white">{data?.title ?? '…'}</h2>
          <p className="text-sm text-cdy-muted">
            {data?.subtitle ?? 'Loading…'}
            {isFetching && data ? ' · updating…' : ''}
          </p>
        </div>
        <nav aria-label="Period" className="flex flex-wrap gap-1 rounded-xl border border-cdy-navy-border bg-cdy-navy-light p-1">
          {DASHBOARD_VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              aria-pressed={view === v.id}
              className={`min-h-[40px] rounded-lg px-3 text-sm transition-colors ${
                view === v.id ? 'bg-cdy-red font-semibold text-white' : 'text-cdy-muted hover:text-cdy-white'
              }`}
            >
              {v.label}
            </button>
          ))}
        </nav>
      </div>

      {isError ? (
        <div className="flex items-center justify-between rounded-lg border border-[var(--cdy-danger)]/30 bg-[var(--cdy-danger)]/10 px-4 py-3">
          <p className="text-sm text-[var(--cdy-danger)]">Failed to load the dashboard.</p>
          <button onClick={() => void refetch()} className="text-sm text-cdy-muted underline hover:text-cdy-white">
            Retry
          </button>
        </div>
      ) : isLoading || !data ? (
        <div className="space-y-3">
          <div className="h-40 animate-pulse rounded-xl bg-cdy-navy-light" />
          <div className="h-40 animate-pulse rounded-xl bg-cdy-navy-light" />
        </div>
      ) : data.layout === 'single' ? (
        <SingleLayout d={data} />
      ) : data.layout === 'series' ? (
        <SeriesLayout d={data} />
      ) : (
        <OverallLayout d={data} />
      )}
    </div>
  );
}
