-- F0.6 (plan de decisiones 2027-1, sección 13.3): lo que le toca al tutor
-- pasa a ser obligatorio en cada pago. Cierra el expand–contract que abrió
-- 20261221000000_payment_tutor_payout_amount, y tiene que quedar aplicada
-- antes de cambiar la comisión (F1): así ningún pago depende del respaldo
-- base × tasa, que con la tasa nueva daría otra cifra.
--
-- APLICAR SOLO CUANDO EL CÓDIGO DE F0 YA ESTÉ DESPLEGADO EN PRODUCCIÓN. El
-- código de antes de F0 no escribe esta columna: con NOT NULL, sus pagos
-- nuevos fallarían al guardarse.

-- Pagos que haya creado el código de antes de F0 entre la migración anterior
-- y su despliegue: la regla de ese momento (85 %), igual que el llenado de
-- 20261221000000. Las bases son pesos enteros, así que es exacto al centavo.
UPDATE "payments"
   SET "tutor_payout_amount" = ROUND("tutor_payout_base" * 0.85, 2)
 WHERE "tutor_payout_amount" IS NULL;

ALTER TABLE "payments" ALTER COLUMN "tutor_payout_amount" SET NOT NULL;
