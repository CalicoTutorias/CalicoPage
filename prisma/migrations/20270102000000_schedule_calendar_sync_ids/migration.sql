-- Varios calendarios de Google por tutor. Solo agrega una columna; quien ya
-- tenía uno elegido lo sigue usando desde `calendar_sync_id` hasta que vuelva
-- a guardar su configuración (ver syncCalendarIdsOf en bookable-blocks.js).

ALTER TABLE "schedules" ADD COLUMN "calendar_sync_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
