-- F0 (plan de decisiones 2027-1, sección 13.3): cada pago guarda lo que le
-- toca al tutor, en pesos, al crearse. Hasta hoy se calculaba al leer como
-- tutor_payout_base × 0,85; así, cuando cambie la comisión, los pagos viejos
-- conservan lo que ya se les prometió.
--
-- Nullable a propósito (expand–contract): el código desplegado antes de esta
-- migración no escribe la columna, y el código nuevo lee con respaldo
-- (si viene vacía, base × 0,85). Se vuelve NOT NULL en otra migración (F0.6)
-- cuando ningún pago la tenga vacía, antes de cambiar la comisión (F1).

ALTER TABLE "payments" ADD COLUMN "tutor_payout_amount" DECIMAL(10,2);

-- Llenado con la regla vigente hasta hoy. Todas las bases del RDS son pesos
-- enteros (revisado el 2026-12-21: 41 pagos), así que × 0,85 es exacto al
-- centavo. Solo escribe la columna nueva.
UPDATE "payments"
   SET "tutor_payout_amount" = ROUND("tutor_payout_base" * 0.85, 2)
 WHERE "tutor_payout_amount" IS NULL;
