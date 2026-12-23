-- F3 Precio por tutor: lo que cobra por hora cada tutor en cada materia.
--
-- Solo agrega una columna que admite NULL (NULL = cobra el precio recomendado
-- de la materia, courses.base_price): nadie cambia de precio al aplicarla y el
-- código anterior sigue funcionando con la base ya migrada. Aplicar ANTES de
-- desplegar: el código nuevo lee esta columna en cada búsqueda y cada cobro.

-- AlterTable
ALTER TABLE "tutor_courses" ADD COLUMN "price_per_hour" DECIMAL(10,2);
