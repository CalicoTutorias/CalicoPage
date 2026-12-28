'use client';

/**
 * Métricas → "Resumen". One period (picker at the top) drives everything below it:
 * the KPIs against the previous period of the same size, the activity and
 * earnings chart by week or month, where the net came from, the rankings
 * and the repasos; the sessions themselves are listed in Tutorías, linked
 * from here with the same dates. Sessions and their money count on the
 * day they are given, in Bogotá time (src/shared/metrics/period.js); what has
 * not happened yet is shown apart, as a projection. The net KPI is the real
 * profit: the expenses recorded in Dinero (by category, on the day they were
 * paid) and the 4x1000 are subtracted. Amounts start covered (MoneyPrivacy).
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, CircleDollarSign, Inbox, ListChecks, PiggyBank, RefreshCcw, Users, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { DEFAULT_PRESET, addDays, formatDay, parseDay, presetPeriod } from '@/shared/metrics/period';
import PeriodPicker from './PeriodPicker';
import PeriodKpi from './PeriodKpi';
import ActivityChart from './ActivityChart';
import NetComposition from './NetComposition';
import RankingCard from './RankingCard';
import { pct, rangeLabel } from './format';
import EventEarningsTable from '../EventEarningsTable';
import { useMoney } from './MoneyPrivacy';
import { ERROR_BOX, MUTED } from '../../eventos/_components/ui';

/** Last day of a [from, to) range: Tutorías filters by inclusive days. */
const lastDay = (toExclusive) => formatDay(addDays(parseDay(toExclusive), -1));

export default function MetricsSummary() {
  const { t, locale } = useI18n();
  const { money } = useMoney();

  const [preset, setPreset] = useState(DEFAULT_PRESET);
  const [bucketOverride, setBucketOverride] = useState(null);
  const [selected, setSelected] = useState(null); // bucket picked on the chart
  // Last settled response, tagged with the period and reload it answers:
  // skeletons while the period changes, only the button spins on "Refrescar".
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);

  const base = useMemo(() => presetPeriod(preset), [preset]);
  const bucket = bucketOverride ?? base.bucket;
  const period = useMemo(() => ({ from: base.from, to: base.to, bucket }), [base.from, base.to, bucket]);
  const periodKey = `${period.from}|${period.to}|${period.bucket}`;

  useEffect(() => {
    let ignore = false;
    const key = { period: periodKey, reload };
    Promise.all([
      AdminService.metricsPeriod(period),
      AdminService.metricsOverview(),
      AdminService.metricsEventEarnings({ from: period.from, to: period.to }),
    ])
      .then(([periodRes, ovRes, eventsRes]) => {
        if (ignore) return;
        setResult({
          ...key,
          data: periodRes.success ? periodRes : null,
          error: periodRes.success ? '' : t('admin.metrics.errors.period'),
          // The "right now" strip and the repasos table degrade on their own.
          overview: ovRes.success ? ovRes : null,
          eventEarnings: eventsRes.success ? eventsRes : null,
          eventsError: !eventsRes.success,
        });
      })
      .catch(() => {
        if (!ignore) setResult({ ...key, data: null, error: t('admin.metrics.errors.period'), overview: null, eventEarnings: null, eventsError: true });
      });
    return () => { ignore = true; };
  }, [period, periodKey, reload, t]);

  const loading = result?.period !== periodKey;
  const refreshing = !loading && result.reload !== reload;
  const data = loading ? null : result.data;
  const overview = loading ? null : result.overview;
  const eventEarnings = loading ? null : result.eventEarnings;
  const eventsError = !loading && result.eventsError;
  const error = loading ? '' : result.error;

  const changePreset = (next) => {
    setPreset(next);
    setBucketOverride(null);
    setSelected(null);
  };
  const changeBucket = (next) => {
    setBucketOverride(next);
    setSelected(null);
  };

  const cur = data?.summary?.current;
  const prev = data?.summary?.previous;
  const prevLabel = data ? rangeLabel(data.previousPeriod.from, data.previousPeriod.to, locale) : '';
  const busy = loading || !data;
  // The bar picked on the chart, or the whole period.
  const sessionsRange = selected ?? period;

  return (
    <div className="flex flex-col gap-4">
      {/* Header: the one period control */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <p className={`text-xs ${MUTED} max-w-xl`}>
          {data ? t('admin.metrics.period.showing', { range: rangeLabel(data.period.from, data.period.to, locale) }) : ' '}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <PeriodPicker
            preset={preset}
            period={period}
            bucket={bucket}
            onPreset={changePreset}
            onBucket={changeBucket}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReload((n) => n + 1)}
            disabled={refreshing || loading}
            title={t('admin.dashboard.cacheNote')}
          >
            <RefreshCcw className={refreshing ? 'animate-spin' : ''} />
            {t('admin.dashboard.refresh')}
          </Button>
        </div>
      </div>

      {error && <p className={ERROR_BOX}>{error}</p>}

      {/* KPIs of the period vs the previous one */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <PeriodKpi
          icon={CalendarCheck}
          label={t('admin.metrics.kpi.held')}
          value={cur?.held ?? 0}
          current={cur?.held}
          previous={prev?.held}
          previousLabel={prevLabel}
          loading={busy}
          sub={cur && t('admin.metrics.kpi.heldSub', { hours: cur.hoursHeld, upcoming: cur.upcoming })}
        />
        <PeriodKpi
          icon={CircleDollarSign}
          label={t('admin.metrics.kpi.gross')}
          value={money(cur?.gross)}
          current={cur?.gross}
          previous={prev?.gross}
          previousLabel={prevLabel}
          loading={busy}
          sub={cur && (cur.sessions.discount > 0
            ? t('admin.metrics.kpi.grossSubDiscount', { sessions: money(cur.sessions.gross), events: money(cur.events.collected), discount: money(cur.sessions.discount) })
            : t('admin.metrics.kpi.grossSub', { sessions: money(cur.sessions.gross), events: money(cur.events.collected) }))}
        />
        <PeriodKpi
          icon={PiggyBank}
          label={t('admin.metrics.kpi.net')}
          value={money(cur?.realNet)}
          current={cur?.realNet}
          previous={prev?.realNet}
          previousLabel={prevLabel}
          loading={busy}
          sub={cur && [
            t('admin.metrics.kpi.netSub', { margin: pct(cur.realMargin, locale) }),
            cur.costs.total !== 0 && t('admin.metrics.kpi.netSubCosts', { costs: money(cur.costs.total) }),
            cur.projected.calicoNet > 0 && t('admin.metrics.kpi.netSubProjected', { projected: money(cur.projected.calicoNet) }),
          ].filter(Boolean).join(' · ')}
        />
        <PeriodKpi
          icon={XCircle}
          label={t('admin.metrics.kpi.cancellation')}
          value={pct(cur?.cancellationRate, locale)}
          current={cur?.cancellationRate}
          previous={prev?.cancellationRate}
          lowerIsBetter
          previousLabel={prevLabel}
          loading={busy}
          sub={cur && t('admin.metrics.kpi.cancellationSub', { canceled: cur.canceled, total: cur.held + cur.canceled })}
        />
      </div>

      {/* Right now: not tied to the period */}
      {overview && (
        <p className={`text-xs ${MUTED} flex items-center gap-4 flex-wrap`}>
          <span className="inline-flex items-center gap-1">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            {t('admin.metrics.now.activeTutors', {
              count: overview.activeTutors ?? '—',
              days: overview.activeTutorsWindowDays ?? 7,
            })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
            {t('admin.metrics.now.pendingApplications', { count: overview.pendingApplications ?? 0 })}
          </span>
        </p>
      )}

      {/* Activity and earnings + where the net came from */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        <div className="xl:col-span-2">
          <ActivityChart
            buckets={data?.buckets}
            bucket={data?.period?.bucket ?? bucket}
            loading={busy}
            selectedKey={selected?.key ?? null}
            onSelect={setSelected}
          />
        </div>
        <NetComposition
          items={data?.composition}
          summary={cur}
          loading={busy}
          onExpenseSaved={() => setReload((n) => n + 1)}
        />
      </div>

      {/* Rankings of the period */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <RankingCard title={t('admin.metrics.ranking.courses')} items={data?.rankings?.courses} loading={busy} />
        <RankingCard
          title={t('admin.metrics.ranking.tutors')}
          items={data?.rankings?.tutors}
          loading={busy}
          hrefOf={(tutor) => routes.ADMIN_TUTOR_DETAIL(tutor.id)}
        />
      </div>

      {/* Repasos of the period — the "repasos" part of the net */}
      <EventEarningsTable data={eventEarnings} loading={loading} error={eventsError} />

      {/* The sessions behind every number above live in Tutorías (one list,
          with detail, material and actions): link there with the dates set. */}
      <div className="flex justify-end">
        <Button asChild variant="secondary" size="sm">
          <Link href={routes.ADMIN_SESSIONS_RANGE(sessionsRange.from, lastDay(sessionsRange.to))}>
            <ListChecks />
            {t('admin.metrics.seeSessions', { range: rangeLabel(sessionsRange.from, sessionsRange.to, locale) })}
          </Link>
        </Button>
      </div>
    </div>
  );
}
