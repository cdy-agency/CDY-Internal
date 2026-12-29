-- Supplier purchases paid in instalments. Additive only: no existing column
-- is changed, so historical data is untouched.

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN "billDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN "billId" TEXT;

-- CreateTable
CREATE TABLE "BillInstalment" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillInstalment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillInstalment_dueDate_idx" ON "BillInstalment"("dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "BillInstalment_billId_number_key" ON "BillInstalment"("billId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_billId_key" ON "FixedAsset"("billId");

-- AddForeignKey
ALTER TABLE "BillInstalment" ADD CONSTRAINT "BillInstalment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
