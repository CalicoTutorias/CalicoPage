'use client';

/**
 * "Actividad y ganancia": per week or month of the period, the tutoring
 * sessions as stacked bars (given / scheduled / canceled, left axis) and
 * what Calico really kept as a line (right axis): the net of sessions and
 * repasos minus the expenses recorded in Dinero (infra, impuestos…) on the
 * day they were paid, which also get their own line. The real net is solid;
 * what is still to happen (paid sessions not given yet, upcoming repasos)
 * continues as a dashed projection. Clicking a bar picks that week or month.
 * Amounts are masked until the eye of the page is pressed (MoneyPrivacy).
 *
 * Every figure comes from GET /api/admin/metrics/period; nothing is derived
 * here beyond laying it out.
 */

import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useI18n } from '@/lib/i18n';
import { bogotaToday, formatDay } from '@/shared/metrics/period';
import { CARD, INK, MUTED } from '../../eventos/_components/ui';
import { bucketLabel, rangeLabel } from './format';
import { useMoney } from './MoneyPrivacy';

const COLORS = {
  held: 'var(--calico-green-success)',
  upcoming: 'var(--calico-slate-300)',
  canceled: 'var(--calico-danger)',
  net: 'var(--calico-orange)',
  costs: 'var(--calico-slate-700)',
  grid: 'var(--calico-slate-100)',
  axis: 'var(--calico-slate-500)',
};

const SUB = `text-[11px] ${MUTED}`;

function ActivityTooltip({ active, payload, labels, money, locale }) {
  if (!active || !payload?.length) return null;
  const b = payload[0].payload;
  return (
    <div className="flex flex-col gap-0.5 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-white px-3 py-2 text-xs shadow-sm max-w-[260px]">
      <span className={`font-semibold ${INK}`}>{rangeLabel(b.from, b.to, locale)}</span>
      <span>{labels.held}: <strong>{b.held}</strong> · {labels.hours(b.hoursHeld)}</span>
      {b.upcoming > 0 && <span>{labels.upcoming}: <strong>{b.upcoming}</strong></span>}
      {b.canceled > 0 && <span>{labels.canceled}: <strong>{b.canceled}</strong></span>}

      <span className={`mt-1 font-semibold ${INK}`}>{labels.net}: {money(b.realNet)}</span>
      <span className={SUB}>{labels.gross}: {money(b.gross)}</span>
      {b.sessions.discount > 0 && <span className={SUB}>{labels.discount}: {money(b.sessions.discount)}</span>}
      <span className={SUB}>{labels.tutors}: {money(b.sessions.tutorPayout + b.events.tutorPayout)}</span>
      <span className={SUB}>{labels.wompi}: {money(b.sessions.wompiFee + b.events.wompiFee)}</span>
      {b.events.count > 0 && (
        <span className={SUB}>{labels.events(b.events.count)}: {money(b.events.calicoNet)}</span>
      )}
      {b.costs.total !== 0 && (
        <>
          <span className={SUB}>{labels.costs}: − {money(b.costs.total)}</span>
          {b.costs.byCategory.map((c) => (
            <span key={c.name ?? '—'} className={`${SUB} pl-2`}>· {c.name ?? labels.uncategorized}: {money(c.amount)}</span>
          ))}
          {b.costs.gmf > 0 && <span className={`${SUB} pl-2`}>· {labels.gmf}: {money(b.costs.gmf)}</span>}
        </>
      )}
      {(b.projected.calicoNet > 0 || b.projected.sessions > 0) && (
        <span className={`mt-1 ${SUB}`}>{labels.projected}: {money(b.projected.calicoNet)}</span>
      )}
    </div>
  );
}

export default function ActivityChart({ buckets = [], bucket, loading = false, selectedKey = null, onSelect }) {
  const { t, locale } = useI18n();
  const { money, compact } = useMoney();

  if (loading) {
    return (
      <div className={`${CARD} p-4`}>
        <div className="h-5 w-48 bg-[var(--calico-slate-100)] rounded animate-pulse mb-3" />
        <div className="h-72 bg-[var(--calico-slate-50)] rounded-[var(--radius-lg)] animate-pulse" />
      </div>
    );
  }

  const today = formatDay(bogotaToday());
  // A bucket that has not started yet has no real net: leave the solid line
  // out there instead of drawing it down to zero.
  const data = buckets.map((b) => ({
    ...b,
    label: bucketLabel(b.key, bucket, locale),
    net: b.from > today ? null : b.realNet,
    costLine: b.from > today ? null : b.costs.total,
    netProjected: null,
  }));
  // Dashed projection: from the last real point through every bucket that has
  // something still to happen.
  const firstProjected = data.findIndex((d) => d.projected.calicoNet > 0);
  if (firstProjected >= 0) {
    for (let i = Math.max(0, firstProjected - 1); i < data.length; i += 1) {
      const d = data[i];
      if (i >= firstProjected && d.projected.calicoNet <= 0 && d.from > today) break;
      d.netProjected = (d.net ?? 0) + d.projected.calicoNet;
    }
  }
  const empty = data.every((d) => d.held + d.upcoming + d.canceled === 0 && !d.realNet && !d.projected.calicoNet);
  const hasCosts = data.some((d) => d.costs.total !== 0);

  const labels = {
    held: t('admin.metrics.activity.held'),
    upcoming: t('admin.metrics.activity.upcoming'),
    canceled: t('admin.metrics.activity.canceled'),
    net: t('admin.metrics.activity.net'),
    projected: t('admin.metrics.activity.projected'),
    gross: t('admin.metrics.activity.gross'),
    discount: t('admin.metrics.activity.discount'),
    tutors: t('admin.metrics.activity.tutors'),
    wompi: t('admin.metrics.activity.wompi'),
    costs: t('admin.metrics.activity.costs'),
    gmf: t('admin.metrics.activity.gmf'),
    uncategorized: t('admin.metrics.costs.uncategorized'),
    hours: (h) => t('admin.metrics.activity.hours', { hours: h }),
    events: (n) => t('admin.metrics.activity.events', { count: n }),
  };

  const handleClick = (state) => {
    const index = Number(state?.activeTooltipIndex);
    if (!Number.isInteger(index) || !data[index]) return;
    onSelect?.(data[index].key === selectedKey ? null : data[index]);
  };

  return (
    <div className={`${CARD} p-4`}>
      <h3 className={`text-sm font-semibold ${INK}`}>{t('admin.metrics.activity.title')}</h3>
      <p className={`text-xs ${MUTED} mb-3`}>{t('admin.metrics.activity.subtitle')}</p>

      {empty ? (
        <div className={`h-72 flex items-center justify-center text-sm ${MUTED}`}>{t('admin.metrics.activity.empty')}</div>
      ) : (
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} onClick={handleClick} className="cursor-pointer">
              <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: COLORS.axis }} tickLine={false} />
              <YAxis yAxisId="count" allowDecimals={false} tick={{ fontSize: 11, fill: COLORS.axis }} tickLine={false} axisLine={false} />
              <YAxis
                yAxisId="money"
                orientation="right"
                tick={{ fontSize: 11, fill: COLORS.axis }}
                tickLine={false}
                axisLine={false}
                tickFormatter={compact}
                width={64}
              />
              <Tooltip content={<ActivityTooltip labels={labels} money={money} locale={locale} />} cursor={{ fill: 'var(--calico-orange-soft)', opacity: 0.5 }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="count" dataKey="held" name={labels.held} stackId="s" fill={COLORS.held} maxBarSize={36} />
              <Bar yAxisId="count" dataKey="upcoming" name={labels.upcoming} stackId="s" fill={COLORS.upcoming} maxBarSize={36} />
              <Bar yAxisId="count" dataKey="canceled" name={labels.canceled} stackId="s" fill={COLORS.canceled} maxBarSize={36} radius={[4, 4, 0, 0]} />
              <Line yAxisId="money" type="monotone" dataKey="net" name={labels.net} stroke={COLORS.net} strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
              <Line
                yAxisId="money"
                type="monotone"
                dataKey="netProjected"
                name={labels.projected}
                stroke={COLORS.net}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 2 }}
                connectNulls
                legendType="plainline"
              />
              {hasCosts && (
                <Line
                  yAxisId="money"
                  type="stepAfter"
                  dataKey="costLine"
                  name={labels.costs}
                  stroke={COLORS.costs}
                  strokeWidth={1.5}
                  dot={{ r: 2 }}
                  connectNulls={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className={`text-[11px] ${MUTED} mt-2`}>
        {selectedKey ? t('admin.metrics.activity.selectedHint') : t('admin.metrics.activity.clickHint')}
      </p>
    </div>
  );
}
