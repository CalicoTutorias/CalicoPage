# Libro de movimientos (finanzas)

Responde tres preguntas que el dashboard no respondía: **cuánta plata tiene Calico** (caja por cuenta), **cuánto le debe a tutores y estudiantes** y **cuánto ganó** en un periodo. Pantalla: `/home/admin/finanzas`.

## Conceptos

| Concepto | Definición |
| --- | --- |
| Cuenta | Dónde está la plata: `WOMPI`, `BANK`, `CASH` (`finance_accounts`). `gmf_applies` = sus salidas causan 4x1000. |
| Fecha de corte | Desde ella todo movimiento entra al libro (`finance_settings.cutoff_date`). Solo se cambia mientras el libro está vacío. |
| Movimiento | Plata real que entra (`IN`) o sale (`OUT`) de una cuenta (`ledger_entries`). Solo se agrega: un trigger rechaza `UPDATE`/`DELETE`; se corrige con un `REVERSAL`. |
| Caja | Saldo inicial + entradas − salidas, por cuenta. |
| Por pagar | Lo devengado a tutores (sesiones ya ocurridas + repasos realizados) − lo transferido. |
| Comprometido | Lo que les toca a los tutores de tutorías pagadas que aún no ocurren (`tutor_payout_amount`), lo que les tocará por las horas de paquetes sin agendar + devoluciones pendientes de tutorías, paquetes y repasos. |
| Cobrado y sin dictar | Horas de paquetes prepagados abiertos que faltan por dictar (`owed.packages`): ya están en la caja y todavía no son ganancia. |
| Disponible | Caja − por pagar − comprometido. |
| Ganancia | Sesiones y repasos **cuando ocurren** (`fees.js`, `event-earnings.js`) + lo que queda de tutorías canceladas y de paquetes cerrados − 4x1000 − gastos + otros ingresos ± ajustes. |

## Movimientos automáticos (proyectados)

`finance-ledger.service.syncLedger()` corre antes de cada lectura y crea lo que falte a partir de las filas que ya describen el dinero. Cada movimiento lleva una `source_key` única, así que reproyectar nunca duplica.

| Origen | Movimientos |
| --- | --- |
| `payments` pagado por Wompi | `SESSION_CHARGE` (IN, Wompi) + `WOMPI_FEE` (OUT, estimado) |
| `payments` manual pagado (comprobante) | `SESSION_CHARGE` (IN, cuenta de cobros manuales) |
| `session_packages` prepagado (`paid_at`) | `SESSION_CHARGE` + `WOMPI_FEE` por la compra completa, el día de la compra; `REFUND` si se devolvió |
| `payments` de una tutoría de un paquete prepagado | Ningún cobro (ya entró con la compra); sí el `TUTOR_PAYOUT` |
| `payments.tutor_payout_status = paid` | `TUTOR_PAYOUT` (OUT, lo guardado en `tutor_payout_amount`, cuenta usada) |
| `payments.refund_status = Refunded` | `REFUND` (OUT, total o parcial) |
| `event_payments` | `EVENT_CHARGE` + `WOMPI_FEE`; `REFUND` si se devolvió |
| Inscripción confirmada de repaso manual | `EVENT_CHARGE` (IN, cuenta de cobros manuales) |
| `event_tutor_payouts` | `EVENT_TUTOR_PAYOUT` (OUT) |
| Toda salida de una cuenta con 4x1000 | `GMF` (OUT, `gmf_rate` × monto, estimado) |

Solo entran hechos con fecha ≥ corte. Los cursos de prueba (`TEST123`) entran a caja con `exclude_from_profit`.

## Movimientos manuales

`OPENING_BALANCE` (fechado en el corte), `EXPENSE` (con categoría), `OTHER_INCOME` (un aporte de capital se marca fuera de ganancia), `TRANSFER` (par OUT/IN con `transfer_group_id`), `ADJUSTMENT` (con motivo). El comprobante de un movimiento manual es opcional (decisión de Felipe, 2026-12-08); si se adjunta, el servidor lo verifica igual.

## Tutorías canceladas

- **Con regla** (`sessions.cancellation_rule`, desde 2027-1): cuentan **el día de la cancelación**. Ganancia = cobrado − devolución − parte del tutor (`canceledKept`) − comisión de Wompi. Ejemplo de 45.000 en la última hora: 45.000 − 20.250 − 18.000 = 6.750, menos 2.252 de Wompi. Registrar después la devolución solo resta su 4x1000.
- **Anteriores** (sin regla): solo restan la comisión de Wompi, el día en que se registra la devolución.
- `payments.refund_amount` guarda lo que hay que devolver desde que se cancela (`refund_status = Pending`). `session-refunds` lo usa cuando no se escribe otro monto, y entrega `refundDue` y `refundPercent`.
- Aparecen en Dinero; Métricas sigue contando solo tutorías dictadas.

## Paquetes prepagados

Un paquete se cobra una vez y se gana hora por hora (`src/shared/payments/prepaid-package.js`):

- **Caja**: la compra y su comisión de Wompi entran una sola vez, el día de la compra.
- **Ganancia**: cada hora dictada (o perdida por cancelar tarde o no llegar) cuenta ese día, con su parte de la comisión de la compra (`packageWompiFee`). Ejemplo, 8 h por 306.000: cada hora deja 38.250 − 30.600 del tutor − 1.310 de Wompi = 6.340.
- **Tutoría cancelada cuyas horas vuelven**: no cuenta en nada ni aparece en Devoluciones (`package.paid_at` con `refund_status = None`).
- **Al cerrarse** (vencido o devuelto): lo que nadie usó, menos lo que se devuelve, es de Calico **ese día**, y paga su parte de Wompi (`profit.packages`, `prepaidClosing`). Registrar después la devolución solo resta su 4x1000.
- **Devolución**: `session_packages.refund_status = Pending` sale en Devoluciones, con la llave o el Nequi del estudiante. Se registra con `POST session-refunds { packageId }`; nunca más que las horas sin usar.
- Siempre cuadra: cobrado = dictado + perdido + sin dictar + sin usar de los cerrados.
- Métricas cuenta las horas dictadas con su parte de Wompi (`WOMPI_GROSS` y `WOMPI_COUNT` en `metrics-exclusions.js`), no los cierres.
- Un paquete manual (`paid_at` NULL) no usa nada de esto: cada tutoría es su propio cobro.

## Comprobantes

`finance-proofs/{yyyy-mm}/{24 hex}.{png|jpg|webp|pdf}` en el bucket privado (`src/shared/finance/finance-proof.js`). Presign en `POST /api/admin/finance/proofs/presigned-url`; el servidor verifica el objeto (`headObject`) y lo etiqueta `confirmed` al registrarlo.

**Pagar a un tutor exige cuenta y comprobante** (lote semanal, pago individual y pagos de repasos). Una transferencia fechada antes del corte es historia: no lo exige y no entra al libro (así se marcan como pagados los pagos viejos al arrancar).

## Repasos

Cada repaso guarda la regla con la que se creó (`events.earnings_rule`) y la conserva.

### `LEVEL_BASED`: los creados desde F6 (diciembre de 2026)

Números en `src/shared/payments/repaso-pricing.js`; las cuentas siguen en `src/lib/payments/event-earnings.js`.

- **Mínimo por tutor** `M` = 1,5 × precio recomendado del nivel × horas. Se guarda en `events.tutor_min_payout` al crear el repaso (si el admin lo deja vacío, se pone el sugerido; sin materia, nivel intermedio): cambiar después el nivel de la materia no lo cambia.
- **Precio sugerido** = (n × M + 30 000 de Calico) / 11 + comisión de Wompi, redondeado hacia arriba a 50. El admin puede poner otro.
- **Desde el inscrito 12** (en orden de confirmación), lo que queda de cada pago después de Wompi se reparte 30 % para los tutores y 70 % para Calico.
- **Menos de 11 inscritos**: el cron diario avisa a los admins y ellos deciden. Si lo cancelan, los pagos quedan como devoluciones pendientes. Si no lo cancelan y la fecha pasa, el repaso se hizo: cada tutor recibe `M` y Calico lo que quede, aunque sea menos de 30 000 o negativo.

### `MIN_OR_SHARE`: los creados antes

Los tutores reciben `máx(n × M, 40 % × R)`, con `M` = mínimo por tutor (`events.tutor_min_payout`, 60 000/h × horas si no se definió) y `R` = recaudo − comisiones Wompi. El repaso solo se realiza si `R ≥ n × M`.

Repaso gratis: no recauda y, si no se define `tutor_min_payout`, no se le debe nada a los tutores (neto de Calico = 0). Si el equipo define un pago por tutor `M` (total por el repaso, no por hora), a cada tutor se le deben `M` con cualquier inscrito y el neto de Calico es `−n × M`: el repaso es una pérdida y así entra a la ganancia del periodo y a lo que se les debe a los tutores. En un repaso gratis nunca se usa el valor por hora de respaldo.

### Repasos ya realizados

La migración `20261116170000_event_earnings_rule` marca como `LEGACY` los repasos que ya terminaron: se leen con la regla vieja (60 000/h desde 8 inscritos + 70 % del excedente) y no aparecen como deuda, porque sus tutores ya se pagaron.

## Por pagar a tutores

Es exactamente el "Total a transferir" de Pagos a tutores: tutorías (`payouts.service.listPendingPayoutsByTutor`) + repasos (`payouts.service.listEventPayouts`). Los repasos se pagan en Pagos a tutores → Repasos (ya no dentro de cada evento).

## API (admin)

`/api/admin/finance/{settings, accounts[/:id], categories[/:id], summary, entries[/:id/reverse | /:id/proof], proofs/presigned-url, session-refunds}`. `POST session-refunds` recibe exactamente uno de `paymentId` o `packageId`. Cambios en rutas existentes: `payouts/*/mark-paid` y `bulk-mark-paid` aceptan `accountId`, `paidAt`, `proofS3Key`; `events/:id/tutor-payouts` acepta `accountId`, `proofS3Key`; `events/:id/payments/:paymentId/refunded` acepta `amount` (parcial), `accountId`, `refundedAt`, `proofS3Key`.

## Arranque

1. `pnpm exec prisma migrate deploy` (migración `20261116000000_finance_ledger`, crea cuentas Wompi / Banco / Efectivo y categorías) y `pnpm db:generate`.
2. En Finanzas → Configuración: fecha de corte (primer día de un mes) y cuentas por defecto.
3. Registrar el saldo inicial de cada cuenta con su extracto.
4. Marcar como pagados, con su fecha real anterior al corte, los pagos a tutores que ya se hicieron.

## Pendiente (fase 3)

Conciliación y cierre de mes contra extractos; hoy se ajusta con movimientos `ADJUSTMENT`.
