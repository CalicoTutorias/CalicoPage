-- F5-B Paquetes pagados por adelantado: el estudiante compra las horas en la
-- página con un solo cobro de Wompi y después agenda (src/shared/payments/
-- prepaid-package.js).
--
-- Solo agrega un valor a un enum, un enum y columnas que admiten NULL o traen
-- valor por defecto. Los paquetes de hoy quedan con `paid_at` en NULL: siguen
-- siendo manuales y se cobran tutoría por tutoría. El código anterior sigue
-- funcionando con la base ya migrada. Aplicar ANTES de desplegar.

-- PostgreSQL ≥ 12 acepta ADD VALUE en una migración mientras el valor no se use
-- en ella.
ALTER TYPE "PaymentIntentKindEnum" ADD VALUE 'package';

-- CreateEnum
CREATE TYPE "PackageCloseReasonEnum" AS ENUM ('Expired', 'Refunded');

-- AlterTable
ALTER TABLE "session_packages"
    ADD COLUMN "price_per_hour" DECIMAL(10,2),
    ADD COLUMN "amount" DECIMAL(10,2),
    ADD COLUMN "wompi_id" TEXT,
    ADD COLUMN "intent_reference" TEXT,
    ADD COLUMN "paid_at" TIMESTAMP(3),
    ADD COLUMN "terms_accepted_at" TIMESTAMP(3),
    ADD COLUMN "expires_at" TIMESTAMP(3),
    ADD COLUMN "expiry_reminded_at" TIMESTAMP(3),
    ADD COLUMN "close_reason" "PackageCloseReasonEnum",
    ADD COLUMN "forfeited_amount" DECIMAL(10,2),
    ADD COLUMN "refund_status" "EventRefundStatusEnum" NOT NULL DEFAULT 'None',
    ADD COLUMN "refund_amount" DECIMAL(10,2),
    ADD COLUMN "refund_reason" TEXT,
    ADD COLUMN "refund_method" TEXT,
    ADD COLUMN "refund_method_details" TEXT,
    ADD COLUMN "refunded_at" TIMESTAMP(3),
    ADD COLUMN "refunded_by_id" TEXT,
    ADD COLUMN "refund_account_id" TEXT,
    ADD COLUMN "refund_proof_s3_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "session_packages_wompi_id_key" ON "session_packages"("wompi_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_packages_intent_reference_key" ON "session_packages"("intent_reference");

-- CreateIndex
CREATE INDEX "session_packages_status_expires_at_idx" ON "session_packages"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "session_packages" ADD CONSTRAINT "session_packages_refund_account_id_fkey" FOREIGN KEY ("refund_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
