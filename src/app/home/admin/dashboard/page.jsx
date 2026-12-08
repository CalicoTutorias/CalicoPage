'use client';

import { Suspense } from 'react';
import { useI18n } from '@/lib/i18n';
import AdminTabs, { AdminTabsFallback, useAdminTab } from '../_components/AdminTabs';
import MetricsSummary from '../_components/metrics/MetricsSummary';
import GrowthView from '../_components/metrics/GrowthView';
import { MoneyPrivacyProvider, MoneyPrivacyToggle } from '../_components/metrics/MoneyPrivacy';
import { INK } from '../eventos/_components/ui';

const METRICS_TABS = ['summary', 'growth'];

/**
 * /home/admin/dashboard — Métricas, en dos sub-pestañas:
 *   - summary: actividad y ganancia del periodo (KPIs, gráfica, de dónde sale
 *              el neto, rankings y repasos)
 *   - growth:  recompra, cohortes y rentabilidad por materia (ex Crecimiento)
 * Every amount starts covered on each visit; the eye button shows them
 * (MoneyPrivacy.jsx), in both sub-tabs.
 */
function AdminMetricsView() {
  const { t } = useI18n();
  const [tab, setTab] = useAdminTab(METRICS_TABS, 'summary');

  return (
    <MoneyPrivacyProvider>
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className={`text-lg font-bold ${INK} min-w-0`}>{t('admin.dashboard.title')}</h2>
          <MoneyPrivacyToggle />
        </div>
        <AdminTabs
          ariaLabel={t('admin.dashboard.title')}
          active={tab}
          onChange={setTab}
          items={METRICS_TABS.map((key) => ({ key, label: t(`admin.metrics.tabs.${key}`) }))}
        />
        {tab === 'summary' && <MetricsSummary />}
        {tab === 'growth' && <GrowthView />}
      </div>
    </MoneyPrivacyProvider>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<AdminTabsFallback />}>
      <AdminMetricsView />
    </Suspense>
  );
}
