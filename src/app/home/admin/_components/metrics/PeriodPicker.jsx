'use client';

/**
 * The one period control of the metrics page: a preset (or a chosen month)
 * and how to group it (weeks or months). Everything below it reads the same
 * period. Weekly grouping is offered only while it fits the chart.
 */

import { CalendarRange } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { PRESETS, bogotaToday, formatDay, weeksAllowed } from '@/shared/metrics/period';
import AdminTabs from '../AdminTabs';
import { INPUT } from '../../eventos/_components/ui';

const MONTH_PRESET = /^\d{4}-\d{2}$/;

export default function PeriodPicker({ preset, period, bucket, onPreset, onBucket }) {
  const { t } = useI18n();
  const isMonth = MONTH_PRESET.test(preset);
  const thisMonth = formatDay(bogotaToday()).slice(0, 7);

  const onSelect = (value) => {
    if (value === 'month') onPreset(isMonth ? preset : thisMonth);
    else onPreset(value);
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <CalendarRange className="w-4 h-4 text-[var(--calico-slate-500)]" aria-hidden="true" />
      <select
        className={`${INPUT} h-9 py-0 w-auto`}
        aria-label={t('admin.metrics.period.label')}
        value={isMonth ? 'month' : preset}
        onChange={(e) => onSelect(e.target.value)}
      >
        {PRESETS.map((p) => (
          <option key={p} value={p}>{t(`admin.metrics.period.presets.${p}`)}</option>
        ))}
        <option value="month">{t('admin.metrics.period.presets.month')}</option>
      </select>
      {isMonth && (
        <input
          type="month"
          className={`${INPUT} h-9 py-0 w-auto`}
          aria-label={t('admin.metrics.period.monthLabel')}
          value={preset}
          max={thisMonth}
          onChange={(e) => e.target.value && onPreset(e.target.value)}
        />
      )}
      {weeksAllowed(period.from, period.to) && (
        <AdminTabs
          mode="filter"
          size="sm"
          ariaLabel={t('admin.metrics.period.groupBy')}
          active={bucket}
          onChange={onBucket}
          items={[
            { key: 'week', label: t('admin.metrics.period.week') },
            { key: 'month', label: t('admin.metrics.period.month') },
          ]}
        />
      )}
    </div>
  );
}
