-- Central double-entry ledger, accounting reports, asset register,
-- multi reserve accounts, VAT configuration, salary advances.
--
-- All changes are additive: no existing column is dropped or rewritten, so
-- historical financial data is preserved. The ledger itself is populated by
-- the API (LedgerSyncService) on first start from the existing records.
--
-- NOTE: statements marked "pre-existing drift" bring the migration history in
-- line with schema.prisma (Venture.deletedAt etc. were never migrated) and are
-- idempotent so they are safe on databases that were synced with db push.

-- CreateEnum
CREATE TYPE "ExpenseClassification" AS ENUM ('OPERATING_EXPENSE', 'ASSET_PURCHASE');

-- CreateEnum
CREATE TYPE "IncomeCategory" AS ENUM ('RETAINER', 'NON_RETAINER', 'SOFTWARE', 'PRODUCTION_EVENTS', 'OTHER_BUSINESS', 'LOAN', 'CAPITAL', 'OTHER_INFLOW');

-- CreateEnum
CREATE TYPE "TaxType" AS ENUM ('VAT', 'PAYE', 'OTHER');

-- CreateEnum
CREATE TYPE "VatPricingMode" AS ENUM ('EXCLUSIVE', 'INCLUSIVE');

-- CreateEnum
CREATE TYPE "ReserveCategory" AS ENUM ('EMERGENCY', 'EQUIPMENT', 'TAX', 'GENERAL_SAVINGS', 'OTHER');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "JournalEntryKind" AS ENUM ('POSTING', 'REVERSAL');

-- CreateEnum
CREATE TYPE "AssetCategory" AS ENUM ('EQUIPMENT_MACHINERY', 'FURNITURE_OFFICE', 'COMPUTERS_IT', 'VEHICLES', 'OTHER');

-- CreateEnum
CREATE TYPE "DepreciationMethod" AS ENUM ('STRAIGHT_LINE', 'DECLINING_BALANCE', 'NONE');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'DISPOSED');

-- CreateEnum
CREATE TYPE "SalaryAdvanceStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'PARTIALLY_RECOVERED', 'RECOVERED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AdvanceRecoveryMethod" AS ENUM ('SINGLE_DEDUCTION', 'INSTALMENTS', 'MANUAL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ExpenseCategory" ADD VALUE 'RENT';
ALTER TYPE "ExpenseCategory" ADD VALUE 'UTILITIES';
ALTER TYPE "ExpenseCategory" ADD VALUE 'EQUIPMENT_RENTAL';

-- DropIndex
DROP INDEX IF EXISTS "PayrollLineItem_paymentStatus_idx";

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "supplierInvoiceNumber" TEXT,
ADD COLUMN     "vatAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "vatEligible" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CashFlowAdjustment" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "recurrence" TEXT NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "taxId" TEXT,
ADD COLUMN     "vatApplicable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "vatPricing" "VatPricingMode" NOT NULL DEFAULT 'EXCLUSIVE',
ADD COLUMN     "vatRate" DECIMAL(5,2) NOT NULL DEFAULT 18;

-- AlterTable
ALTER TABLE "CompanyAccount" ADD COLUMN     "openingBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "openingBalanceDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DirectIncome" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "incomeCategory" "IncomeCategory",
ADD COLUMN     "isInternalTransfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "projectId" TEXT,
ADD COLUMN     "vatAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "billId" TEXT,
ADD COLUMN     "classification" "ExpenseClassification" NOT NULL DEFAULT 'OPERATING_EXPENSE',
ADD COLUMN     "inputVatAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "inputVatEligible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isInternalTransfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "supplierInvoiceNumber" TEXT,
ADD COLUMN     "supplierTin" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "incomeCategory" "IncomeCategory",
ADD COLUMN     "vatInclusive" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PayrollLineItem" ADD COLUMN     "advanceRecovery" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ReserveAccount" ADD COLUMN     "category" "ReserveCategory" NOT NULL DEFAULT 'GENERAL_SAVINGS',
ADD COLUMN     "createdBy" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "ReserveTransaction" ADD COLUMN     "companyAccountId" TEXT,
ADD COLUMN     "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "TaxPayment" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "taxType" "TaxType" NOT NULL DEFAULT 'VAT';

-- AlterTable
ALTER TABLE "Venture" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "subtype" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "companyAccountId" TEXT,
    "reserveAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "kind" "JournalEntryKind" NOT NULL DEFAULT 'POSTING',
    "cashFlowClass" TEXT NOT NULL DEFAULT 'NONE',
    "cashFlowLabel" TEXT,
    "fingerprint" TEXT NOT NULL,
    "reversalOfId" TEXT,
    "supersededAt" TIMESTAMP(3),
    "postedBy" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "memo" TEXT,
    "incomeCategory" "IncomeCategory",
    "clientId" TEXT,
    "employeeId" TEXT,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualJournal" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "lines" JSONB NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ManualJournal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAsset" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "AssetCategory" NOT NULL,
    "purchaseValue" DECIMAL(14,2) NOT NULL,
    "purchaseDate" TIMESTAMP(3) NOT NULL,
    "usefulLifeMonths" INTEGER NOT NULL,
    "depreciationMethod" "DepreciationMethod" NOT NULL DEFAULT 'STRAIGHT_LINE',
    "salvageValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "description" TEXT,
    "expenseId" TEXT,
    "fundingAccountId" TEXT,
    "status" "AssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "disposedAt" TIMESTAMP(3),
    "disposalValue" DECIMAL(14,2),
    "disposalAccountId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAdvance" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'RWF',
    "requestDate" TIMESTAMP(3) NOT NULL,
    "paymentDate" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "recoveryMethod" "AdvanceRecoveryMethod" NOT NULL DEFAULT 'SINGLE_DEDUCTION',
    "instalmentAmount" DECIMAL(12,2),
    "expectedRecoveryDate" TIMESTAMP(3),
    "status" "SalaryAdvanceStatus" NOT NULL DEFAULT 'PENDING',
    "recoveredAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paidFromAccountId" TEXT,
    "rejectionReason" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalaryAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAdvanceRecovery" (
    "id" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "recoveredAt" TIMESTAMP(3) NOT NULL,
    "method" TEXT NOT NULL,
    "payrollRunId" TEXT,
    "payrollLineItemId" TEXT,
    "accountId" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalaryAdvanceRecovery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_companyAccountId_key" ON "LedgerAccount"("companyAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_reserveAccountId_key" ON "LedgerAccount"("reserveAccountId");

-- CreateIndex
CREATE INDEX "LedgerAccount_type_idx" ON "LedgerAccount"("type");

-- CreateIndex
CREATE INDEX "LedgerAccount_subtype_idx" ON "LedgerAccount"("subtype");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_reversalOfId_key" ON "JournalEntry"("reversalOfId");

-- CreateIndex
CREATE INDEX "JournalEntry_date_idx" ON "JournalEntry"("date");

-- CreateIndex
CREATE INDEX "JournalEntry_sourceType_sourceId_idx" ON "JournalEntry"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "JournalEntry_sourceKey_idx" ON "JournalEntry"("sourceKey");

-- CreateIndex
CREATE INDEX "JournalEntry_supersededAt_idx" ON "JournalEntry"("supersededAt");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_sourceKey_version_kind_key" ON "JournalEntry"("sourceKey", "version", "kind");

-- CreateIndex
CREATE INDEX "JournalLine_entryId_idx" ON "JournalLine"("entryId");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- CreateIndex
CREATE INDEX "JournalLine_incomeCategory_idx" ON "JournalLine"("incomeCategory");

-- CreateIndex
CREATE INDEX "ManualJournal_date_idx" ON "ManualJournal"("date");

-- CreateIndex
CREATE INDEX "ManualJournal_deletedAt_idx" ON "ManualJournal"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_expenseId_key" ON "FixedAsset"("expenseId");

-- CreateIndex
CREATE INDEX "FixedAsset_category_idx" ON "FixedAsset"("category");

-- CreateIndex
CREATE INDEX "FixedAsset_status_idx" ON "FixedAsset"("status");

-- CreateIndex
CREATE INDEX "FixedAsset_deletedAt_idx" ON "FixedAsset"("deletedAt");

-- CreateIndex
CREATE INDEX "SalaryAdvance_employeeId_idx" ON "SalaryAdvance"("employeeId");

-- CreateIndex
CREATE INDEX "SalaryAdvance_status_idx" ON "SalaryAdvance"("status");

-- CreateIndex
CREATE INDEX "SalaryAdvance_deletedAt_idx" ON "SalaryAdvance"("deletedAt");

-- CreateIndex
CREATE INDEX "SalaryAdvanceRecovery_advanceId_idx" ON "SalaryAdvanceRecovery"("advanceId");

-- CreateIndex
CREATE INDEX "SalaryAdvanceRecovery_payrollRunId_idx" ON "SalaryAdvanceRecovery"("payrollRunId");

-- CreateIndex
CREATE INDEX "SalaryAdvanceRecovery_deletedAt_idx" ON "SalaryAdvanceRecovery"("deletedAt");

-- CreateIndex
CREATE INDEX "Expense_classification_idx" ON "Expense"("classification");

-- CreateIndex
CREATE INDEX "Expense_billId_idx" ON "Expense"("billId");

-- CreateIndex
CREATE INDEX "ReserveAccount_deletedAt_idx" ON "ReserveAccount"("deletedAt");

-- CreateIndex
CREATE INDEX "ReserveTransaction_transactionDate_idx" ON "ReserveTransaction"("transactionDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Venture_deletedAt_idx" ON "Venture"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VentureExpense_deletedAt_idx" ON "VentureExpense"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VentureIncome_deletedAt_idx" ON "VentureIncome"("deletedAt");

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvanceRecovery" ADD CONSTRAINT "SalaryAdvanceRecovery_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "SalaryAdvance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Data backfill ─────────────────────────────────────────────

-- Reserve deposits/withdrawals used to create an Expense / DirectIncome row.
-- Money moved to/from a reserve is an internal transfer: flag those rows so
-- they no longer count as expenses or income (the ReserveTransaction itself
-- is posted to the ledger as a transfer).
UPDATE "Expense"
SET "isInternalTransfer" = true
WHERE "vendorName" = 'Reserve Fund'
  AND "notes" LIKE 'Reserve fund deposit:%';

UPDATE "DirectIncome"
SET "isInternalTransfer" = true
WHERE "category" = 'Reserve'
  AND "description" LIKE 'Reserve withdrawal:%';

-- Existing reserve movements keep their original timing.
UPDATE "ReserveTransaction" SET "transactionDate" = "createdAt";

-- Paying a bill auto-created an Expense. Link those historical expenses to
-- their bill so the ledger treats them as settling accounts payable rather
-- than as a second expense (the bill already recognised the cost).
UPDATE "Expense" e
SET "billId" = m.bill_id
FROM (
  SELECT DISTINCT ON (b.id) b.id AS bill_id, x.id AS expense_id
  FROM "Bill" b
  JOIN "Expense" x
    ON x."vendorName" = b."vendorName"
   AND x.amount = b.amount
   AND x.category = 'SUPPLIER'
   AND x."billId" IS NULL
   AND b."paidAt" IS NOT NULL
   AND x.date = b."paidAt"
  WHERE b.status = 'PAID'
  ORDER BY b.id, x."createdAt"
) m
WHERE e.id = m.expense_id;
