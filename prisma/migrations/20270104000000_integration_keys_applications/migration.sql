-- Las llaves activas que ya leen todo lo demás también leen las postulaciones
-- de tutor. Las llaves con permisos parciales no cambian.
UPDATE "integration_keys"
SET "scopes" = array_append("scopes", 'applications:read')
WHERE "revoked_at" IS NULL
  AND "scopes" @> ARRAY['sessions:read', 'events:read', 'courses:read', 'metrics:read']
  AND NOT ("scopes" @> ARRAY['applications:read']);
