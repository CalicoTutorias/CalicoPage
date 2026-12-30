-- Confirmación del tutor: toda tutoría pagada nace 'Pending' y queda confirmada
-- ('Accepted') o rechazada ('Rejected') cuando el tutor responde. Los estados ya
-- existían; aquí se guarda qué respondió, cuándo, desde dónde y por qué, y qué
-- tutoría nueva reemplaza a una rechazada.
--
-- Solo agrega enums y columnas que admiten NULL: el código anterior sigue
-- funcionando con la base ya migrada. Aplicar ANTES de desplegar: el código
-- nuevo lee estas columnas en todas las consultas de tutorías.
--
-- No define qué pasa si el tutor no responde: `confirmation_requested_at` deja
-- la fecha guardada y un resultado nuevo sería un valor más del enum.

-- CreateEnum
CREATE TYPE "SessionTutorResponseEnum" AS ENUM ('Confirmed', 'Declined');

-- CreateEnum
CREATE TYPE "SessionTutorResponseChannelEnum" AS ENUM ('Email', 'App');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "tutor_response" "SessionTutorResponseEnum",
ADD COLUMN "tutor_responded_at" TIMESTAMP(3),
ADD COLUMN "tutor_response_channel" "SessionTutorResponseChannelEnum",
ADD COLUMN "tutor_response_reason" TEXT,
ADD COLUMN "confirmation_requested_at" TIMESTAMP(3),
ADD COLUMN "rebooked_from_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "sessions_rebooked_from_id_key" ON "sessions"("rebooked_from_id");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_rebooked_from_id_fkey"
    FOREIGN KEY ("rebooked_from_id") REFERENCES "sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
