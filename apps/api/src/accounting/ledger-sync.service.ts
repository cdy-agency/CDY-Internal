import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { JournalEntryKind, LedgerAccountType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EXCLUDE_OLD_DATA_CUTOFF_KEY, EXCLUDE_OLD_DATA_ENABLED_KEY } from '../settings/settings.service';
import {
  SUBTYPE,
  SYSTEM_ACCOUNTS,
  companyAccountCode,
  reserveAccountCode,
} from './chart-of-accounts';
import { monthKey } from './depreciation.util';
import {
  DesiredEntry,
  DesiredLine,
  fingerprintEntry,
  projectLedger,
} from './ledger-projection';

export interface SyncResult {
  posted: number;
  reversed: number;
  unchanged: number;
  durationMs: number;
  skipped?: boolean;
}

/** Advisory-lock key so only one sync runs at a time across all API instances. */
const LEDGER_LOCK_KEY = 7_270_001;

/**
 * Keeps the central double-entry ledger in step with every financial record.
 *
 * The ledger is a projection: `projectLedger()` says what each source record
 * should currently look like as a journal entry; this service diffs that
 * against what is posted and writes only the differences:
 *   - new source record      → POSTING v1
 *   - edited source record   → REVERSAL of the old version + POSTING v(n+1)
 *   - deleted source record  → REVERSAL only
 * Nothing is ever updated or deleted in place, so the ledger is a complete
 * audit trail, and `@@unique([sourceKey, version, kind])` plus the advisory
 * lock make duplicate postings impossible.
 *
 * Reversals carry the original entry's date, so period reports always show
 * the corrected figures while the audit trail shows when the change was made.
 */
@Injectable()
export class LedgerSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LedgerSyncService.name);
  private lastSignature: string | null = null;
  private inFlight: Promise<SyncResult> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    // Backfill / catch up in the background so boot is never blocked.
    setTimeout(() => {
      this.ensureSynced().catch((err) => this.logger.error('Initial ledger sync failed', err));
    }, 2_000);
  }

  /** Safety net: catches raw-SQL writes and rolls depreciation into a new month. */
  @Cron('*/15 * * * *', { name: 'ledger-sync' })
  async scheduledSync() {
    await this.ensureSynced(true).catch((err) => this.logger.error('Scheduled ledger sync failed', err));
  }

  /**
   * Bring the ledger up to date if any source table changed since the last
   * sync. Called at the start of every ledger-backed report, so reports
   * always reflect the latest recorded / edited / reversed transactions.
   */
  async ensureSynced(force = false): Promise<SyncResult> {
    if (this.inFlight) return this.inFlight;
    const signature = await this.sourceSignature();
    if (!force && signature === this.lastSignature) {
      return { posted: 0, reversed: 0, unchanged: 0, durationMs: 0, skipped: true };
    }
    this.inFlight = this.sync()
      .then((res) => {
        this.lastSignature = signature;
        return res;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  /**
   * A cheap fingerprint of every source table (row counts, soft-delete
   * counts, latest modification). Works across multiple API instances
   * without any shared in-memory state.
   */
  private async sourceSignature(): Promise<string> {
    const rows = await this.prisma.$queryRaw<Array<{ sig: string }>>`
      SELECT concat_ws('|',
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "Invoice"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "Payment"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "CreditNote"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "DirectIncome"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "Expense"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "Bill"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "PayrollRun"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "PayrollLineItem"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "SalaryAdvance"),
        (SELECT concat(count(*), ':', count("deletedAt"), ':', max("createdAt")) FROM "SalaryAdvanceRecovery"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "ReserveAccount"),
        (SELECT concat(count(*), ':', max("createdAt")) FROM "ReserveTransaction"),
        (SELECT concat(count(*), ':', count("deletedAt"), ':', max("createdAt")) FROM "TaxPayment"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "FixedAsset"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "ManualJournal"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "CompanyAccount"),
        (SELECT concat(count(*), ':', max("updatedAt")) FROM "BalanceSheetEntry"),
        (SELECT string_agg(concat(key, '=', value), ',' ORDER BY key) FROM "FinanceSetting" WHERE key IN ('exclude_old_data_enabled', 'exclude_old_data_cutoff'))
      ) AS sig
    `;
    return `${rows[0]?.sig ?? ''}|${monthKey(new Date())}`;
  }

  /** Make sure every system / company / reserve account exists. */
  async ensureAccounts(tx: Prisma.TransactionClient = this.prisma): Promise<Map<string, string>> {
    const existing = await tx.ledgerAccount.findMany({ select: { id: true, code: true } });
    const byCode = new Map(existing.map((a) => [a.code, a.id]));

    const missing = SYSTEM_ACCOUNTS.filter((a) => !byCode.has(a.code));
    if (missing.length) {
      await tx.ledgerAccount.createMany({
        data: missing.map((a) => ({ ...a, isSystem: true })),
        skipDuplicates: true,
      });
    }

    const companyAccounts = await tx.companyAccount.findMany({
      where: { deletedAt: undefined },
      select: { id: true, name: true, type: true },
    });
    for (const c of companyAccounts) {
      const code = companyAccountCode(c.id);
      const name = `${c.name} (${c.type === 'MOBILE_MONEY' ? 'mobile money' : c.type.toLowerCase()})`;
      await tx.ledgerAccount.upsert({
        where: { code },
        create: {
          code,
          name,
          type: LedgerAccountType.ASSET,
          subtype: SUBTYPE.BANK,
          isSystem: false,
          companyAccountId: c.id,
        },
        update: { name },
      });
    }

    const reserves = await tx.reserveAccount.findMany({
      where: { deletedAt: undefined },
      select: { id: true, name: true },
    });
    for (const r of reserves) {
      const code = reserveAccountCode(r.id);
      await tx.ledgerAccount.upsert({
        where: { code },
        create: {
          code,
          name: `Reserve — ${r.name}`,
          type: LedgerAccountType.ASSET,
          subtype: SUBTYPE.RESERVE,
          isSystem: false,
          reserveAccountId: r.id,
        },
        update: { name: `Reserve — ${r.name}` },
      });
    }

    const all = await tx.ledgerAccount.findMany({ select: { id: true, code: true } });
    return new Map(all.map((a) => [a.code, a.id]));
  }

  /** Dynamic accounts for legacy manual balance-sheet labels (MAN-A:/MAN-L:). */
  private async ensureManualAccounts(
    tx: Prisma.TransactionClient,
    desired: DesiredEntry[],
    byCode: Map<string, string>,
  ) {
    const needed = new Map<string, string>();
    for (const e of desired) {
      for (const l of e.lines) {
        if (!byCode.has(l.accountCode) && /^MAN-[AL]:/.test(l.accountCode)) {
          needed.set(l.accountCode, l.memo ?? l.accountCode.slice(6));
        }
      }
    }
    for (const [code, label] of needed) {
      const isAsset = code.startsWith('MAN-A:');
      const acc = await tx.ledgerAccount.upsert({
        where: { code },
        create: {
          code,
          name: label,
          type: isAsset ? LedgerAccountType.ASSET : LedgerAccountType.LIABILITY,
          subtype: isAsset ? SUBTYPE.OTHER_ASSET : SUBTYPE.OTHER_LIABILITY,
          isSystem: false,
        },
        update: {},
      });
      byCode.set(code, acc.id);
    }
  }

  /**
   * Same pre-migration cutoff the Finance / CEO dashboards use
   * (DataCutoffService): only applied when the toggle is on and a valid date
   * is set.
   */
  private async loadCutoff(tx: Prisma.TransactionClient): Promise<Date | null> {
    const rows = await tx.financeSetting.findMany({
      where: { key: { in: [EXCLUDE_OLD_DATA_ENABLED_KEY, EXCLUDE_OLD_DATA_CUTOFF_KEY] } },
      select: { key: true, value: true },
    });
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    if (get(EXCLUDE_OLD_DATA_ENABLED_KEY) !== 'true') return null;
    const raw = get(EXCLUDE_OLD_DATA_CUTOFF_KEY);
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  /** Load every source record the projection needs. Soft-deleted rows are excluded. */
  private async loadSources(tx: Prisma.TransactionClient) {
    const cutoff = await this.loadCutoff(tx);
    const [
      invoices,
      payments,
      creditNotes,
      directIncome,
      expenses,
      bills,
      payrollRuns,
      advances,
      advanceRecoveries,
      reserveTransactions,
      taxPayments,
      assets,
      companyAccounts,
      manualJournals,
      balanceSheetEntries,
    ] = await Promise.all([
      tx.invoice.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          invoiceNumber: true,
          clientId: true,
          status: true,
          serviceType: true,
          incomeCategory: true,
          subtotal: true,
          taxAmount: true,
          total: true,
          sentAt: true,
          createdAt: true,
          writtenOffAt: true,
          updatedAt: true,
          paidAt: true,
          client: { select: { companyName: true, contactName: true } },
        },
      }),
      tx.payment.findMany({
        where: { deletedAt: null },
        select: { id: true, invoiceId: true, amount: true, method: true, accountId: true, paidAt: true },
      }),
      tx.creditNote.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          creditNoteNumber: true,
          invoiceId: true,
          amount: true,
          status: true,
          issuedAt: true,
          refundPaidAt: true,
        },
      }),
      tx.directIncome.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          description: true,
          clientId: true,
          amount: true,
          vatAmount: true,
          paymentMethod: true,
          accountId: true,
          category: true,
          incomeCategory: true,
          isInternalTransfer: true,
          date: true,
        },
      }),
      tx.expense.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          vendorName: true,
          category: true,
          classification: true,
          amount: true,
          inputVatAmount: true,
          inputVatEligible: true,
          paymentMethod: true,
          accountId: true,
          billId: true,
          notes: true,
          isPayrollExpense: true,
          isInternalTransfer: true,
          date: true,
          asset: { select: { category: true, deletedAt: true } },
        },
      }),
      tx.bill.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          vendorName: true,
          category: true,
          notes: true,
          amount: true,
          vatAmount: true,
          vatEligible: true,
          status: true,
          paidAt: true,
          createdAt: true,
          billDate: true,
          asset: { select: { category: true, deletedAt: true } },
          _count: { select: { schedule: true } },
        },
      }),
      tx.payrollRun.findMany({
        where: { deletedAt: null, status: { in: ['PROCESSED', 'LOCKED'] } },
        select: {
          id: true,
          month: true,
          status: true,
          processedAt: true,
          lineItems: {
            select: {
              id: true,
              employeeId: true,
              employeeName: true,
              baseSalary: true,
              bonus: true,
              commission: true,
              grossPay: true,
              taxDeduction: true,
              otherDeductions: true,
              advanceRecovery: true,
              netPay: true,
              paymentStatus: true,
              paidAt: true,
            },
          },
        },
      }),
      tx.salaryAdvance.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          employeeId: true,
          employeeName: true,
          amount: true,
          status: true,
          paymentDate: true,
          paidFromAccountId: true,
        },
      }),
      tx.salaryAdvanceRecovery.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          advanceId: true,
          amount: true,
          method: true,
          accountId: true,
          recoveredAt: true,
          advance: { select: { employeeId: true, deletedAt: true } },
        },
      }),
      tx.reserveTransaction.findMany({
        select: {
          id: true,
          reserveAccountId: true,
          type: true,
          amount: true,
          companyAccountId: true,
          transactionDate: true,
          description: true,
          reserveAccount: { select: { name: true } },
        },
      }),
      tx.taxPayment.findMany({
        where: { deletedAt: null },
        select: { id: true, taxType: true, authorityName: true, amount: true, accountId: true, paidAt: true },
      }),
      tx.fixedAsset.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          category: true,
          purchaseValue: true,
          salvageValue: true,
          purchaseDate: true,
          usefulLifeMonths: true,
          depreciationMethod: true,
          expenseId: true,
          billId: true,
          fundingAccountId: true,
          status: true,
          disposedAt: true,
          disposalValue: true,
          disposalAccountId: true,
          expense: { select: { deletedAt: true } },
          bill: { select: { deletedAt: true } },
        },
      }),
      tx.companyAccount.findMany({
        where: { deletedAt: undefined },
        select: { id: true, name: true, openingBalance: true, openingBalanceDate: true, createdAt: true, deletedAt: true },
      }),
      tx.manualJournal.findMany({
        where: { deletedAt: null },
        select: { id: true, date: true, description: true, lines: true },
      }),
      tx.balanceSheetEntry.findMany({
        where: { deletedAt: null },
        select: { id: true, type: true, label: true, amount: true, asOfDate: true, createdAt: true },
      }),
    ]);

    return {
      now: new Date(),
      cutoff,
      // Includes soft-deleted company accounts: money already recorded
      // against them must not jump to the "unassigned" account.
      companyAccountIds: new Set(companyAccounts.map((c) => c.id)),
      invoices: invoices.map((i) => ({
        ...i,
        clientName: i.client?.companyName || i.client?.contactName || null,
      })),
      payments,
      creditNotes,
      directIncome,
      expenses: expenses.map((e) => ({
        ...e,
        assetCategory: e.asset && !e.asset.deletedAt ? e.asset.category : null,
      })),
      bills: bills.map(({ asset, _count, ...b }) => {
        const liveAsset = asset && !asset.deletedAt ? asset : null;
        return {
          ...b,
          assetCategory: liveAsset ? liveAsset.category : null,
          costWhenPaid: _count.schedule > 0 && !liveAsset,
        };
      }),
      payrollRuns,
      advances,
      // Nested relations are not soft-delete filtered — guard explicitly.
      advanceRecoveries: advanceRecoveries
        .filter((r) => !r.advance.deletedAt)
        .map((r) => ({ ...r, employeeId: r.advance.employeeId })),
      reserveTransactions: reserveTransactions.map((t) => ({
        ...t,
        reserveName: t.reserveAccount.name,
      })),
      taxPayments,
      assets: assets.filter(
        (a) =>
          (!a.expenseId || (a.expense && !a.expense.deletedAt)) &&
          (!a.billId || (a.bill && !a.bill.deletedAt)),
      ),
      companyAccounts: companyAccounts.filter((c) => !c.deletedAt),
      manualJournals,
      balanceSheetEntries,
    };
  }

  /** Full diff-and-post. Serialised across instances by a Postgres advisory lock. */
  async sync(): Promise<SyncResult> {
    const started = Date.now();
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LEDGER_LOCK_KEY})`;

        const byCode = await this.ensureAccounts(tx);
        const sources = await this.loadSources(tx);
        const desired = projectLedger(sources);
        await this.ensureManualAccounts(tx, desired, byCode);

        const active = await tx.journalEntry.findMany({
          where: { kind: JournalEntryKind.POSTING, supersededAt: null },
          select: { id: true, sourceKey: true, version: true, fingerprint: true },
        });
        const activeByKey = new Map(active.map((a) => [a.sourceKey, a]));
        const maxVersions = await tx.journalEntry.groupBy({
          by: ['sourceKey'],
          _max: { version: true },
        });
        const maxVersionByKey = new Map(maxVersions.map((m) => [m.sourceKey, m._max.version ?? 0]));

        const toPost: Array<{ entry: DesiredEntry; version: number; fingerprint: string }> = [];
        const toReverse: string[] = [];
        let unchanged = 0;
        const seen = new Set<string>();

        for (const entry of desired) {
          if (seen.has(entry.sourceKey)) {
            throw new Error(`Duplicate ledger source key ${entry.sourceKey}`);
          }
          seen.add(entry.sourceKey);
          const fingerprint = fingerprintEntry(entry);
          const current = activeByKey.get(entry.sourceKey);
          if (current && current.fingerprint === fingerprint) {
            unchanged++;
            continue;
          }
          if (current) toReverse.push(current.id);
          toPost.push({
            entry,
            version: (maxVersionByKey.get(entry.sourceKey) ?? 0) + 1,
            fingerprint,
          });
        }
        for (const a of active) {
          if (!seen.has(a.sourceKey)) toReverse.push(a.id);
        }

        await this.reverseEntries(tx, toReverse);
        await this.postEntries(tx, toPost, byCode);

        return { posted: toPost.length, reversed: toReverse.length, unchanged };
      },
      { timeout: 300_000, maxWait: 60_000 },
    );

    const durationMs = Date.now() - started;
    if (result.posted || result.reversed) {
      this.logger.log(
        `Ledger synced: ${result.posted} posted, ${result.reversed} reversed, ${result.unchanged} unchanged (${durationMs}ms)`,
      );
    }
    return { ...result, durationMs };
  }

  private async reverseEntries(tx: Prisma.TransactionClient, ids: string[]) {
    if (!ids.length) return;
    const now = new Date();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const originals = await tx.journalEntry.findMany({
        where: { id: { in: chunk } },
        include: { lines: true },
      });
      const entries: Prisma.JournalEntryCreateManyInput[] = [];
      const lines: Prisma.JournalLineCreateManyInput[] = [];
      for (const o of originals) {
        const id = randomUUID();
        entries.push({
          id,
          date: o.date,
          description: `Reversal: ${o.description}`,
          sourceType: o.sourceType,
          sourceId: o.sourceId,
          sourceKey: o.sourceKey,
          version: o.version,
          kind: JournalEntryKind.REVERSAL,
          cashFlowClass: o.cashFlowClass,
          cashFlowLabel: o.cashFlowLabel,
          fingerprint: `REVERSAL:${o.fingerprint}`,
          reversalOfId: o.id,
          createdAt: now,
        });
        for (const l of o.lines) {
          lines.push({
            id: randomUUID(),
            entryId: id,
            accountId: l.accountId,
            debit: l.credit,
            credit: l.debit,
            memo: l.memo,
            incomeCategory: l.incomeCategory,
            clientId: l.clientId,
            employeeId: l.employeeId,
          });
        }
      }
      await tx.journalEntry.createMany({ data: entries });
      if (lines.length) await tx.journalLine.createMany({ data: lines });
      await tx.journalEntry.updateMany({ where: { id: { in: chunk } }, data: { supersededAt: now } });
    }
  }

  private async postEntries(
    tx: Prisma.TransactionClient,
    items: Array<{ entry: DesiredEntry; version: number; fingerprint: string }>,
    byCode: Map<string, string>,
  ) {
    for (let i = 0; i < items.length; i += 500) {
      const chunk = items.slice(i, i + 500);
      const entries: Prisma.JournalEntryCreateManyInput[] = [];
      const lines: Prisma.JournalLineCreateManyInput[] = [];
      for (const { entry, version, fingerprint } of chunk) {
        const id = randomUUID();
        entries.push({
          id,
          date: entry.date,
          description: entry.description.slice(0, 500),
          sourceType: entry.sourceType,
          sourceId: entry.sourceId,
          sourceKey: entry.sourceKey,
          version,
          kind: JournalEntryKind.POSTING,
          cashFlowClass: entry.cashFlowClass,
          cashFlowLabel: entry.cashFlowLabel ?? null,
          fingerprint,
        });
        for (const l of entry.lines) lines.push(this.toLineRow(id, l, byCode, entry.sourceKey));
      }
      await tx.journalEntry.createMany({ data: entries });
      if (lines.length) await tx.journalLine.createMany({ data: lines });
    }
  }

  private toLineRow(
    entryId: string,
    l: DesiredLine,
    byCode: Map<string, string>,
    sourceKey: string,
  ): Prisma.JournalLineCreateManyInput {
    const accountId = byCode.get(l.accountCode);
    if (!accountId) {
      throw new Error(`Unknown ledger account ${l.accountCode} in ${sourceKey}`);
    }
    return {
      id: randomUUID(),
      entryId,
      accountId,
      debit: l.debit,
      credit: l.credit,
      memo: l.memo ?? null,
      incomeCategory: l.incomeCategory ?? null,
      clientId: l.clientId ?? null,
      employeeId: l.employeeId ?? null,
    };
  }
}
