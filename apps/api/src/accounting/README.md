# Accounting module: central double-entry ledger

All financial reports (Balance Sheet, P&L, Cash Flow Statement, Cash Flow
Forecast, VAT portal, Finance dashboard, CEO finance overview) read from one
double-entry ledger (`JournalEntry` / `JournalLine` / `LedgerAccount`).

## How the ledger is built

Users keep recording transactions in the existing modules: invoices,
payments, credit notes, direct income, expenses, bills, payroll, salary
advances, reserve transfers, tax payments, fixed assets and manual journals.
The ledger is a **projection** of those records:

1. `ledger-projection.ts` (pure, unit-tested) turns the source records into
   the journal entries they should produce. Each entry has a `sourceKey`
   such as `INVOICE:<id>`.
2. `LedgerSyncService` compares that projection with the posted entries by
   `sourceKey` and a fingerprint:
   - new record → a POSTING
   - edited record → a REVERSAL of the old posting plus a new POSTING
     (version + 1)
   - deleted record → a REVERSAL only

   Posted lines are never updated or deleted, so the full audit trail is
   kept (`GET /accounting/journal`).
3. Sync runs:
   - on boot
   - every 15 minutes
   - before every report (`ensureSynced()`). This uses a cheap signature of
     the source tables, so an unchanged database costs one query.

   A Postgres advisory lock serialises concurrent syncs, and
   `@@unique([sourceKey, version, kind])` prevents duplicate postings.

Existing historical data is preserved: the first sync posts every existing
record. Opening balances come from three places:
- `CompanyAccount.openingBalance`
- manual journals
- legacy `BalanceSheetEntry` snapshots

All of them are posted against *Opening balances (pre-system equity)*.

## Key rules

| Topic | Treatment |
| --- | --- |
| Revenue | Invoice net amount (excl. VAT), credited when the invoice is issued, to the income category's revenue account |
| VAT | Output VAT → VAT payable (2100); recoverable input VAT → 1220. Never revenue or expense. |
| Loans / capital received | Direct income with category LOAN → Loans (liability); CAPITAL → Owner's capital (equity) |
| Reserve transfers | Dr reserve / Cr operating cash (and back). Internal: no income, no expense |
| Asset purchases | Capitalised to a fixed-asset account, then depreciated monthly (straight line / declining balance) |
| Salary advance | Paid: Dr Staff advances / Cr cash. Payroll recovery credits the receivable inside the payroll posting. Gross salary is expensed once. |
| Payroll | Dr salaries + commissions (gross) / Cr PAYE, advances, salaries payable (net); payment clears salaries payable |
| Tax remittance | TaxPayment posts Dr VAT payable (or PAYE / other tax). The auto-created `TAX_REMITTANCE` bill is ignored to avoid double counting. |
| Ventures | Venture income and expenses stay in their own sub-ledger, as before, and are not in the company ledger |

Report definitions:
- Revenue: credits to revenue accounts.
- Income: cash actually received from payments, direct income, advance
  repayments and asset disposals.
- Expenses: all expense accounts.
- Available operating cash: cash and bank minus reserves.

## Tests

- `ledger-projection.spec.ts` covers VAT split, loans and capital, reserves,
  advances, asset depreciation, tax remittance and balance.
- A live sync against a seeded database checked:
  - the Balance Sheet balances
  - a second sync is a no-op
  - an edit produces exactly one reversal and one new posting
