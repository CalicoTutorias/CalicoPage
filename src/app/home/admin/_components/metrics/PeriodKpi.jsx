'use client';

/**
 * One KPI of the period with its change against the previous period of the
 * same size. `lowerIsBetter` flips the colour (cancellations).
 */

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { CARD, CHIP, INK, MUTED, TONE } from '../../eventos/_components/ui';
import { change, pct } from './format';

function Trend({ current, previous, lowerIsBetter, previousLabel }) {
  const { t, locale } = useI18n();
  const delta = change(current, previous);
  if (!delta) return null;
  if (delta.isNew) {
    return <span className={`${CHIP} ${TONE.info}`} title={previousLabel}>{t('admin.metrics.kpi.new')}</span>;
  }
  const flat = Math.abs(delta.ratio) < 0.005;
  const up = delta.ratio > 0;
  const good = flat ? null : (up !== Boolean(lowerIsBetter));
  const tone = good == null ? TONE.neutral : good ? TONE.success : TONE.danger;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`${CHIP} ${tone} gap-0.5`} title={t('admin.metrics.kpi.vsPrevious', { period: previousLabel })}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {pct(Math.abs(delta.ratio), locale)}
    </span>
  );
}

export default function PeriodKpi({
  icon: Icon, label, value, sub = null, current, previous, lowerIsBetter = false, previousLabel = '', loading = false,
}) {
  return (
    <div className={`${CARD} p-4 flex flex-col gap-1 min-w-0`}>
      <p className={`text-[11px] font-semibold uppercase tracking-wider ${MUTED} flex items-center gap-1.5`}>
        {Icon && <Icon className="w-3.5 h-3.5 text-[var(--calico-orange)]" aria-hidden="true" />}
        <span className="truncate">{label}</span>
      </p>
      {loading ? (
        <div className="h-7 w-24 bg-[var(--calico-slate-100)] rounded animate-pulse" />
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xl sm:text-2xl font-bold leading-tight ${INK} tabular-nums break-all`}>{value}</span>
          <Trend current={current} previous={previous} lowerIsBetter={lowerIsBetter} previousLabel={previousLabel} />
        </div>
      )}
      {sub && !loading && <p className={`text-xs ${MUTED}`}>{sub}</p>}
    </div>
  );
}
