-- F5 Paquetes de horas: el tutor puede decir que no está de acuerdo con el
-- descuento de los paquetes. Con él no se crean paquetes nuevos.
--
-- Solo agrega una columna con valor por defecto (true = de acuerdo, que es como
-- funciona hoy): el código anterior sigue funcionando con la base ya migrada.
-- Aplicar ANTES de desplegar: el código nuevo lee y escribe esta columna.

-- AlterTable
ALTER TABLE "schedules" ADD COLUMN "accepts_packages" BOOLEAN NOT NULL DEFAULT true;
