'use client';

/**
 * The money of the period in two reads:
 *  - the flow: what was charged, minus coupons, tutors and Wompi, down to
 *    the net of the operation, and then minus what only the finance ledger
 *    knows (expenses by category — infra, impuestos… —, 4x1000, other income,
 *    adjustments) down to the real profit (`summary` = summary.current of the
 *    period endpoint). Expenses are recorded from here or from Dinero;
 *  - where that net came from: sessions given, split by kind (individual,
 *    group, recorded manually), and repasos held — one stacked bar for the
 *    proportions plus a row per source with its count, charge and net.
 */

import { useI18n } from '@/lib/i18n';
import { CARD, INK, MUTED } from '../../eventos/_components/ui';
import { pct } from './format';
import { useMoney } from './MoneyPrivacy';
import RegisterExpenseButton from './RegisterExpenseButton';

export const KIND_COLORS = {
  individual: 'var(--calico-orange)',
  group: 'var(--calico-blue-tutor)',
  manual: 'var(--calico-slate-400)',
  events: 'var(--calico-green)',
};

const NEGATIVE = 'text-[var(--calico-danger-strong)]';

function FlowRow({ label, value, strong = false, minus = false, plus = false, sub = false, negative = false }) {
  const tone = negative ? NEGATIVE : INK;
  return (
    <div className={`flex items-baseline justify-between gap-3 ${sub ? 'pl-3' : ''}`}>
      <span className={`min-w-0 ${sub ? 'text-[11px]' : 'text-xs'} ${strong ? `font-semibold ${INK}` : MUTED}`}>{label}</span>
      <span className={`tabular-nums whitespace-nowrap ${sub ? `text-xs ${MUTED}` : `text-sm ${tone}`} ${strong ? 'font-semibold' : ''}`}>
        {minus ? `− ${value}` : plus ? `+ ${value}` : value}
      </span>
    </div>
  );
}

const DIVIDER = <div className="border-t border-[var(--calico-slate-200)] my-0.5" />;

export default function NetComposition({ items = [], summary = null, loading = false, onExpenseSaved }) {
  const { t, locale } = useI18n();
  const { money } = useMoney();

  if (loading) {
    return <div className={`${CARD} p-4 h-full min-h-48 animate-pulse`} />;
  }

  const positive = items.filter((i) => i.calicoNet > 0);
  const total = positive.reduce((acc, i) => acc + i.calicoNet, 0);
  const visible = items.filter((i) => i.count > 0 || i.calicoNet !== 0);

  return (
    <div className={`${CARD} p-4 flex flex-col gap-3`}>
      <div>
        <h3 className={`text-sm font-semibold ${INK}`}>{t('admin.metrics.composition.title')}</h3>
        <p className={`text-xs ${MUTED}`}>{t('admin.metrics.composition.subtitle')}</p>
      </div>

      {summary && (summary.gross > 0 || summary.costs.total !== 0) && (
        <div className="flex flex-col gap-1 rounded-[var(--radius-lg)] bg-[var(--calico-slate-50)] p-3">
          {summary.sessions.discount > 0 && (
            <FlowRow label={t('admin.metrics.composition.flow.list')} value={money(summary.gross + summary.sessions.discount)} />
          )}
          {summary.sessions.discount > 0 && (
            <FlowRow minus label={t('admin.metrics.composition.flow.discount')} value={money(summary.sessions.discount)} />
          )}
          <FlowRow label={t('admin.metrics.composition.flow.gross')} value={money(summary.gross)} />
          <FlowRow minus label={t('admin.metrics.composition.flow.tutors')} value={money(summary.sessions.tutorPayout + summary.events.tutorPayout)} />
          <FlowRow minus label={t('admin.metrics.composition.flow.wompi')} value={money(summary.sessions.wompiFee + summary.events.wompiFee)} />
          {DIVIDER}
          <FlowRow label={t('admin.metrics.composition.flow.operatingNet')} value={money(summary.calicoNet)} />
          <FlowRow minus label={t('admin.metrics.composition.flow.expenses')} value={money(summary.costs.expenses)} />
          {summary.costs.byCategory.map((c) => (
            <FlowRow sub key={c.name ?? '—'} label={c.name ?? t('admin.metrics.costs.uncategorized')} value={money(c.amount)} />
          ))}
          {summary.costs.gmf !== 0 && (
            <FlowRow minus label={t('admin.metrics.composition.flow.gmf')} value={money(summary.costs.gmf)} />
          )}
          {summary.costs.otherIncome !== 0 && (
            <FlowRow plus label={t('admin.metrics.composition.flow.otherIncome')} value={money(summary.costs.otherIncome)} />
          )}
          {summary.costs.adjustments !== 0 && (
            <FlowRow
              plus={summary.costs.adjustments > 0}
              minus={summary.costs.adjustments < 0}
              label={t('admin.metrics.composition.flow.adjustments')}
              value={money(Math.abs(summary.costs.adjustments))}
            />
          )}
          {DIVIDER}
          <FlowRow strong negative={summary.realNet < 0} label={t('admin.metrics.composition.flow.realNet')} value={money(summary.realNet)} />
        </div>
      )}

      {summary && <RegisterExpenseButton onSaved={onExpenseSaved} />}

      {visible.length === 0 ? (
        <p className={`text-sm ${MUTED} py-6 text-center`}>{t('admin.metrics.composition.empty')}</p>
      ) : (
        <>
          {total > 0 && (
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--calico-slate-100)]" aria-hidden="true">
              {positive.map((i) => (
                <div key={i.kind} style={{ width: `${(i.calicoNet / total) * 100}%`, background: KIND_COLORS[i.kind] }} />
              ))}
            </div>
          )}
          <ul className="flex flex-col gap-2">
            {visible.map((i) => (
              <li key={i.kind} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: KIND_COLORS[i.kind] }} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className={`block text-sm ${INK}`}>{t(`admin.metrics.composition.kinds.${i.kind}`)}</span>
                    <span className={`block text-[11px] ${MUTED}`}>
                      {t(`admin.metrics.composition.count.${i.kind === 'events' ? 'events' : 'sessions'}`, { count: i.count })}
                      {' · '}
                      {t('admin.metrics.composition.charged', { amount: money(i.gross) })}
                    </span>
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className={`block text-sm font-semibold tabular-nums ${INK}`}>{money(i.calicoNet)}</span>
                  {total > 0 && i.calicoNet > 0 && (
                    <span className={`block text-[11px] ${MUTED}`}>{pct(i.calicoNet / total, locale)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
