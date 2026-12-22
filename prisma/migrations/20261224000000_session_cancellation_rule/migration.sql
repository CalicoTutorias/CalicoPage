-- F7 Cancelaciones: con qué regla se canceló una tutoría (src/shared/sessions/
-- cancellation.js). 'Late' (el estudiante canceló con menos de 1 h) es la única
-- tutoría cancelada que le deja plata al tutor.
--
-- Solo agrega un enum y una columna que admite NULL (NULL = cancelada antes de
-- esta regla, o no cancelada): el código anterior sigue funcionando con la base
-- ya migrada. Aplicar ANTES de desplegar: el código nuevo lee esta columna en
-- todas las consultas de tutorías.

-- CreateEnum
CREATE TYPE "CancellationRuleEnum" AS ENUM ('Full', 'Early', 'Late');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "cancellation_rule" "CancellationRuleEnum";
