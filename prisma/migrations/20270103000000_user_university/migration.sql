-- Universidad que cada persona elige, para mostrarle primero lo de su universidad.
-- Solo agrega una columna. Quien ya verificó su correo universitario queda con esa
-- universidad elegida, y la puede cambiar o quitar desde su perfil.

ALTER TABLE "users" ADD COLUMN "university" TEXT;

UPDATE "users" SET "university" = "verified_university" WHERE "verified_university" IS NOT NULL;
