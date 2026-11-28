-- Encuesta por sesión en los repasos de varios días.
--
-- Un repaso dividido en sesiones (events.sessions) pide una encuesta corta al
-- final de cada sesión, con reseña a los tutores. El material es uno solo y se
-- abre a quien respondió la encuesta de todas las sesiones ya terminadas (eso
-- vive en el código, no aquí). Un repaso de una sola sesión usa el índice 0 y
-- sigue exactamente igual.
--
-- Solo agrega columnas con valor por defecto y amplía dos índices únicos: el
-- código anterior sigue funcionando con la base ya migrada (escribe 0 en las
-- columnas nuevas). Aplicar ANTES de desplegar.

-- Encuesta: una por inscripción y sesión (antes, una por inscripción).
ALTER TABLE "event_survey_responses" ADD COLUMN "session_index" INTEGER NOT NULL DEFAULT 0;
DROP INDEX "event_survey_responses_registration_id_key";
CREATE UNIQUE INDEX "event_survey_responses_registration_id_session_index_key"
    ON "event_survey_responses"("registration_id", "session_index");

-- Reseñas de un repaso: una por estudiante, tutor y sesión.
ALTER TABLE "reviews" ADD COLUMN "event_session_index" INTEGER NOT NULL DEFAULT 0;
DROP INDEX "reviews_event_id_student_id_tutor_id_key";
CREATE UNIQUE INDEX "reviews_event_id_event_session_index_student_id_tutor_id_key"
    ON "reviews"("event_id", "event_session_index", "student_id", "tutor_id");
