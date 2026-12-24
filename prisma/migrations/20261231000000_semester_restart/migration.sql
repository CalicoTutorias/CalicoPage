-- Plan F9.8: al empezar un semestre se borran los horarios de los tutores y
-- todos repiten los primeros pasos. Solo agrega dos tablas; no toca datos.

-- Cada reinicio. `backup` guarda los horarios que se borraron.
CREATE TABLE "semester_restarts" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT NOT NULL,
    "tutor_count" INTEGER NOT NULL,
    "block_count" INTEGER NOT NULL,
    "backup" JSONB NOT NULL,

    CONSTRAINT "semester_restarts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "semester_restarts_created_at_idx" ON "semester_restarts"("created_at" DESC);

ALTER TABLE "semester_restarts" ADD CONSTRAINT "semester_restarts_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Lo que el tutor marca a mano: videos vistos y reglas leídas.
CREATE TABLE "tutor_onboarding_checks" (
    "user_id" TEXT NOT NULL,
    "item" VARCHAR(40) NOT NULL,
    "done_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tutor_onboarding_checks_pkey" PRIMARY KEY ("user_id", "item")
);

ALTER TABLE "tutor_onboarding_checks" ADD CONSTRAINT "tutor_onboarding_checks_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
