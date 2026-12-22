-- F9.5 Entrevista nueva para tutores: las notas de la universidad (archivo
-- privado en S3) y las monitorías que ha hecho.
--
-- Solo agrega dos columnas que admiten NULL (NULL = solicitud anterior a esta
-- regla): el código anterior sigue funcionando con la base ya migrada. Aplicar
-- ANTES de desplegar: el código nuevo lee estas columnas en cada solicitud.

-- AlterTable
ALTER TABLE "tutor_applications" ADD COLUMN "grades_s3_key" TEXT,
ADD COLUMN "monitoring_experience" TEXT;
