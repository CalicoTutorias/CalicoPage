-- F7-A "No llegó": el tutor o quien agendó reporta que el otro no se presentó
-- y un admin decide (devolver, reagendar o repartir 50/50). La fila también
-- guarda la multa del tutor: 30 % de comisión en su siguiente tutoría.
--
-- Solo agrega 3 enums y una tabla: el código anterior sigue funcionando con la
-- base ya migrada. Aplicar ANTES de desplegar: el código nuevo lee esta tabla
-- al listar tutorías y pagos a tutores.

-- CreateEnum
CREATE TYPE "NoShowPartyEnum" AS ENUM ('Tutor', 'Student');

-- CreateEnum
CREATE TYPE "NoShowStatusEnum" AS ENUM ('Reported', 'Confirmed', 'Dismissed');

-- CreateEnum
CREATE TYPE "NoShowResolutionEnum" AS ENUM ('Refund', 'Reschedule', 'Split');

-- CreateTable
CREATE TABLE "session_no_shows" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "session_start" TIMESTAMP(3) NOT NULL,
    "tutor_id" TEXT NOT NULL,
    "absent_party" "NoShowPartyEnum" NOT NULL,
    "reported_by_id" TEXT NOT NULL,
    "note" TEXT,
    "status" "NoShowStatusEnum" NOT NULL DEFAULT 'Reported',
    "resolution" "NoShowResolutionEnum",
    "decided_at" TIMESTAMP(3),
    "decided_by_id" TEXT,
    "decision_note" TEXT,
    "penalty_payment_id" TEXT,
    "penalty_amount" DECIMAL(10,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "session_no_shows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "session_no_shows_penalty_payment_id_key" ON "session_no_shows"("penalty_payment_id");

-- CreateIndex
CREATE INDEX "session_no_shows_status_idx" ON "session_no_shows"("status");

-- CreateIndex
CREATE INDEX "session_no_shows_tutor_id_status_idx" ON "session_no_shows"("tutor_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "session_no_shows_session_id_session_start_key" ON "session_no_shows"("session_id", "session_start");

-- AddForeignKey
ALTER TABLE "session_no_shows" ADD CONSTRAINT "session_no_shows_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_no_shows" ADD CONSTRAINT "session_no_shows_tutor_id_fkey" FOREIGN KEY ("tutor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_no_shows" ADD CONSTRAINT "session_no_shows_reported_by_id_fkey" FOREIGN KEY ("reported_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_no_shows" ADD CONSTRAINT "session_no_shows_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_no_shows" ADD CONSTRAINT "session_no_shows_penalty_payment_id_fkey" FOREIGN KEY ("penalty_payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

