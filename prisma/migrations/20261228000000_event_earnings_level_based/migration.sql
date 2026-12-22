-- Repasos (plan F6): tercera regla de pago. Cada tutor recibe mínimo 1,5 × el
-- precio recomendado del nivel × horas; desde el inscrito 12, 30 % para los
-- tutores y 70 % para Calico. Se cancela con menos de 11 inscritos.
--
-- Solo agrega el valor. Los repasos que ya existen conservan su regla, y el
-- DEFAULT de la columna no cambia: la página la escribe al crear cada repaso.
ALTER TYPE "EventEarningsRuleEnum" ADD VALUE 'LEVEL_BASED';
