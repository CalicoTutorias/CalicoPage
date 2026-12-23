-- Descuento de la primera tutoría: cupones que ponen por mitades Calico y el tutor.
--
-- Solo agrega un valor al enum: ningún cupón ni pago existente cambia y el
-- código anterior sigue funcionando con la base ya migrada. Aplicar ANTES de
-- desplegar: sin el valor, crear un cupón SPLIT en el admin falla.

-- AlterEnum
ALTER TYPE "CouponAbsorberEnum" ADD VALUE 'SPLIT';
