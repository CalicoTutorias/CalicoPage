-- F8.8: el estudiante califica (1 a 5) TODO el material de estudio de una
-- tutoría (session_materials) o de un repaso (event_materials). Una fila por
-- estudiante y tutoría/repaso; calificar de nuevo la cambia.
--
-- Solo agrega una tabla: el código anterior sigue funcionando con la base ya
-- migrada. Aplicar ANTES de desplegar (el cliente nuevo de Prisma la usa al
-- listar el material).
--
-- Los dos CHECK también están en prisma/sql/material_ratings_checks.sql, que
-- la suite de integración aplica después de `db push` (db push no los crea).

-- CreateTable
CREATE TABLE "material_ratings" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "session_id" TEXT,
    "event_id" TEXT,
    "rating" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "material_ratings_student_id_idx" ON "material_ratings"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_ratings_session_id_student_id_key" ON "material_ratings"("session_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_ratings_event_id_student_id_key" ON "material_ratings"("event_id", "student_id");

-- AddForeignKey
ALTER TABLE "material_ratings" ADD CONSTRAINT "material_ratings_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_ratings" ADD CONSTRAINT "material_ratings_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_ratings" ADD CONSTRAINT "material_ratings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same as prisma/sql/material_ratings_checks.sql.
ALTER TABLE "material_ratings" ADD CONSTRAINT "material_ratings_session_xor_event"
  CHECK (("session_id" IS NULL) <> ("event_id" IS NULL));
ALTER TABLE "material_ratings" ADD CONSTRAINT "material_ratings_rating_range"
  CHECK ("rating" BETWEEN 1 AND 5);
