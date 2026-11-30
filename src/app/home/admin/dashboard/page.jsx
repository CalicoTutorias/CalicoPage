'use client';

import { Suspense } from 'react';
import { useI18n } from '@/lib/i18n';
import AdminTabs, { AdminTabsFallback, useAdminTab } from '../_components/AdminTabs';
import MetricsSummary from '../_components/metrics/MetricsSummary';
import GrowthView from '../_components/metrics/GrowthView';
import { INK } from '../eventos/_components/ui';

const METRICS_TABS = ['summary', 'growth'];

/**
 * /home/admin/dashboard — Métricas, en dos sub-pestañas:
 *   - summary: actividad y ganancia del periodo (KPIs, gráfica, de dónde sale
 *              el neto, rankings y repasos)
 *   - growth:  recompra, cohortes y rentabilidad por materia (ex Crecimiento)
 */
function AdminMetricsView() {
  const { t } = useI18n();
  const [tab, setTab] = useAdminTab(METRICS_TABS, 'summary');

  return (
    <div className="flex flex-col gap-4">
      <h2 className={`text-lg font-bold ${INK}`}>{t('admin.dashboard.title')}</h2>
      <AdminTabs
        ariaLabel={t('admin.dashboard.title')}
        active={tab}
        onChange={setTab}
        items={METRICS_TABS.map((key) => ({ key, label: t(`admin.metrics.tabs.${key}`) }))}
      />
      {tab === 'summary' && <MetricsSummary />}
      {tab === 'growth' && <GrowthView />}
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<AdminTabsFallback />}>
      <AdminMetricsView />
    </Suspense>
  );
}
