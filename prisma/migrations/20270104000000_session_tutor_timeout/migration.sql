-- El tutor que no responde: plazo de cada solicitud, resultado al vencer y los
-- dos avisos al estudiante (alternativas y recordatorio de 20 minutos).
--
-- La tutoría vencida queda 'Rejected' con tutor_response = 'NoResponse', como
-- historial; nada se borra ni se reasigna solo. Las dos marcas de envío evitan
-- repetir los correos aunque el barrido corra dos veces a la vez.
--
-- Solo agrega valores y columnas que admiten NULL. Las tutorías que ya esperaban
-- respuesta quedan sin plazo: no vencen. Aplicar ANTES de desplegar.

-- AlterEnum
ALTER TYPE "SessionTutorResponseEnum" ADD VALUE 'NoResponse';

-- CreateEnum
CREATE TYPE "SessionTimeoutOutcomeEnum" AS ENUM ('Alternatives', 'NoAlternatives');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "tutor_response_deadline" TIMESTAMP(3),
ADD COLUMN "timeout_outcome" "SessionTimeoutOutcomeEnum",
ADD COLUMN "timeout_notified_at" TIMESTAMP(3),
ADD COLUMN "rebook_deadline_at" TIMESTAMP(3),
ADD COLUMN "reminder_20m_sent_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "sessions_status_tutor_response_deadline_idx" ON "sessions"("status", "tutor_response_deadline");
