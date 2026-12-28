"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/SecureAuthContext";
import { PaymentService } from "../../services/core/PaymentService";
import { useI18n } from "@/lib/i18n";
import routes from "../../../routes";
import YarnLoader from "@/app/components/BrandMotion/YarnLoader";
import TutorReviewsSection from "../../components/TutorProfile/TutorReviewsSection";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/ui/metric-card";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import IncomeFilters from "./_components/IncomeFilters";
import IncomeHistory from "./_components/IncomeHistory";
import IncomeMetrics from "./_components/IncomeMetrics";
import {
  DEFAULT_PRESET, courseOptions, filterEntries, periodBefore, periodOf, summarize, toBars, toEntry,
} from "./_lib/income";

const NO_FILTERS = { preset: DEFAULT_PRESET, custom: null, courseId: "" };

/**
 * "Ingresos": what the tutor earned, what Calico owes them and how it goes.
 * The payments are read once; every figure comes from the same filtered list
 * (_lib/income.js).
 */
export default function TutorIncomePage() {
  const { user } = useAuth();
  const { t, locale, formatCurrency } = useI18n();
  const tutorId = user?.isLoggedIn ? user.uid : null;

  const [entries, setEntries] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState(NO_FILTERS);
  // Kept with the filters it belongs to, so changing them drops it.
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (!tutorId) return undefined;
    let ignore = false;
    PaymentService.getTutorPayments(tutorId).then((result) => {
      if (ignore) return;
      setFailed(!result.success);
      setEntries(result.success ? result.payments.map(toEntry) : null);
    });
    return () => { ignore = true; };
  }, [tutorId, attempt]);

  const ready = entries !== null || failed;

  // Arriving from a "new review" notification: the section only exists once
  // loaded, too late for the browser's own jump to the #anchor.
  useEffect(() => {
    if (!ready || window.location.hash !== `#${routes.TUTOR_REVIEWS_ANCHOR}`) return;
    document.getElementById(routes.TUTOR_REVIEWS_ANCHOR)?.scrollIntoView({ behavior: "smooth" });
  }, [ready]);

  const view = useMemo(() => {
    const all = entries ?? [];
    const { preset, custom, courseId } = filters;
    const period = periodOf(preset, { custom });
    const before = periodBefore(period);
    const inPeriod = filterEntries(all, { ...period, courseId });
    const previous = before ? summarize(filterEntries(all, { ...before, courseId })) : null;
    return {
      period,
      before,
      inPeriod,
      bars: toBars(inPeriod, period),
      current: summarize(inPeriod),
      previous: previous?.count > 0 ? previous : null,
      owed: summarize(all).pending,
      courses: courseOptions(all, locale),
    };
  }, [entries, filters, locale]);

  const change = (patch) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPicked(null);
  };

  const bar = view.bars.find(({ key }) => key === picked) ?? null;

  return (
    <div className="page-container" data-tone="tutor">
      <PageHeader title={t("tutorStats.title")} subtitle={t("tutorStats.subtitle")} />

      {!ready ? (
        <div className="grid min-h-[24rem] place-items-center">
          <YarnLoader label={t("tutorStats.loading")} tone="tutor" />
        </div>
      ) : (
        <div className="flex flex-col gap-[var(--space-4)]">
          {failed ? (
            <Notice
              kind="error"
              action={<Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("common.retry")}</Button>}
            >
              {t("tutorStats.loadError")}
            </Notice>
          ) : (
            <>
              <div className="grid items-start gap-[var(--space-3)] lg:grid-cols-[minmax(0,1fr)_20rem]">
                <MetricCard
                  className="lg:order-last"
                  label={t("tutorStats.cards.nextPayment")}
                  value={view.owed > 0 ? formatCurrency(view.owed) : null}
                  empty={t("tutorStats.cards.nextPaymentNone")}
                  hint={t("tutorStats.cards.nextPaymentHint")}
                />
                <IncomeFilters filters={filters} period={view.period} courses={view.courses} onChange={change} />
              </div>

              <IncomeMetrics
                tutorId={tutorId}
                courseId={filters.courseId}
                period={view.period}
                before={view.before}
                current={view.current}
                previous={view.previous}
                bars={view.bars}
              />

              <IncomeHistory
                // Other filters are another list, from its first rows.
                key={JSON.stringify(filters)}
                entries={bar ? filterEntries(view.inPeriod, bar) : view.inPeriod}
                hasPayments={entries.length > 0}
                bars={view.bars}
                bucket={view.period.bucket}
                bar={bar}
                onPick={setPicked}
                onShowAll={() => change({ preset: "all", courseId: "" })}
              />
            </>
          )}

          <TutorReviewsSection
            id={routes.TUTOR_REVIEWS_ANCHOR}
            // The margin clears the sticky header when a notification jumps here.
            className="scroll-mt-24 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]"
            variant="own"
            tutorId={tutorId}
            subjects={[]}
          />
        </div>
      )}
    </div>
  );
}
