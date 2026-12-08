'use client';

/**
 * Top courses or tutors of the period as horizontal bars, sortable by
 * sessions given or by the Calico net they generated. Only sessions already
 * given count, the same as the "given" bars of the chart.
 */

import { useState } from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import AdminTabs from '../AdminTabs';
import { useMoney } from './MoneyPrivacy';
import { CARD, INK, MUTED } from '../../eventos/_components/ui';

const TOP = 8;

export default function RankingCard({ title, items = [], loading = false, hrefOf = null }) {
  const { t } = useI18n();
  const { money } = useMoney();
  const [sortBy, setSortBy] = useState('sessions');

  const sorted = [...items]
    .sort((a, b) => (b[sortBy] - a[sortBy]) || (b.sessions - a.sessions))
    .slice(0, TOP);
  const max = Math.max(1, ...sorted.map((i) => Math.max(0, i[sortBy])));

  return (
    <div className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className={`text-sm font-semibold ${INK}`}>{title}</h3>
        <AdminTabs
          mode="filter"
          size="sm"
          ariaLabel={t('admin.metrics.ranking.sortBy')}
          active={sortBy}
          onChange={setSortBy}
          items={[
            { key: 'sessions', label: t('admin.metrics.ranking.bySessions') },
            { key: 'calicoNet', label: t('admin.metrics.ranking.byNet') },
          ]}
        />
      </div>

      {loading ? (
        <div className="h-48 bg-[var(--calico-slate-50)] rounded-[var(--radius-lg)] animate-pulse" />
      ) : sorted.length === 0 ? (
        <p className={`text-sm ${MUTED} py-6 text-center`}>{t('admin.metrics.ranking.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {sorted.map((item) => {
            const value = item[sortBy];
            const name = item.code ? `${item.code} · ${item.name}` : item.name;
            const href = hrefOf?.(item);
            return (
              <li key={item.id} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-x-3 gap-y-0.5 flex-wrap">
                  <span className="min-w-0 flex items-baseline gap-1.5">
                    {href ? (
                      <Link href={href} className={`text-sm truncate ${INK} hover:underline`}>{name}</Link>
                    ) : (
                      <span className={`text-sm truncate ${INK}`}>{name}</span>
                    )}
                    {item.rating != null && item.numReviews > 0 && (
                      <span className={`text-[11px] whitespace-nowrap ${MUTED}`}>
                        <Star className="inline w-3 h-3 -mt-0.5 fill-[var(--calico-orange)] text-[var(--calico-orange)]" aria-hidden="true" />
                        {' '}{t('admin.metrics.ranking.rating', { rating: item.rating.toFixed(1), count: item.numReviews })}
                      </span>
                    )}
                  </span>
                  <span className={`text-xs whitespace-nowrap tabular-nums ${MUTED}`}>
                    {sortBy === 'sessions'
                      ? t('admin.metrics.ranking.sessionsValue', { count: item.sessions, net: money(item.calicoNet) })
                      : t('admin.metrics.ranking.netValue', { net: money(item.calicoNet), count: item.sessions })}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--calico-slate-100)] overflow-hidden" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-[var(--calico-orange)]"
                    style={{ width: `${(Math.max(0, value) / max) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
