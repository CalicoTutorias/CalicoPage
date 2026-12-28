"use client";

import { useEffect, useState } from "react";
import { MetricCard } from "@/components/ui/metric-card";
import { useI18n } from "@/lib/i18n";
import { formatDay } from "@/shared/metrics/period";
import { ReviewService } from "../../../services/core/ReviewService";

const daysOf = (period) => (period?.from ? { from: formatDay(period.from), to: formatDay(period.to) } : {});

/** The rating of the reviews received in the period and in the one before. */
function useRating({ tutorId, courseId, period, before }) {
  const query = JSON.stringify({
    tutorId,
    current: { ...daysOf(period), courseId },
    previous: before && { ...daysOf(before), courseId },
  });
  const [state, setState] = useState({ query: null });

  useEffect(() => {
    let ignore = false;
    const { tutorId: id, current, previous } = JSON.parse(query);
    Promise.all([
      ReviewService.getRating(id, current),
      previous ? ReviewService.getRating(id, previous) : null,
    ]).then(([now, then]) => {
      if (!ignore) setState({ query, failed: !now.success, rating: now, before: then?.success ? then : null });
    });
    return () => { ignore = true; };
  }, [query]);

  return state.query === query ? state : { loading: true };
}

/** The shape of the chart at a glance; the chart below carries its values. */
function Trend({ bars }) {
  if (bars.length < 2) return null;
  const max = Math.max(...bars.map(({ amount }) => amount));
  const points = bars.map(({ amount }, i) => `${(i / (bars.length - 1)) * 100},${36 - (amount / max) * 32}`).join(" ");
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" className="h-12 w-full min-w-0 sm:w-40">
      <polyline points={points} fill="none" stroke="var(--role-line)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** What was earned, large, and how the period went, each against the one before. */
export default function IncomeMetrics({ tutorId, courseId, period, before, current, previous, bars }) {
  const { t, locale, formatCurrency } = useI18n();
  const reviews = useRating({ tutorId, courseId, period, before });

  const decimal = (value) => new Intl.NumberFormat(locale === "en" ? "en-US" : "es-CO", { maximumFractionDigits: 1 }).format(value);
  const hours = (value) => t("tutorStats.cards.hoursValue", { hours: decimal(value) });
  const label = (name) => t(`tutorStats.cards.${name}`, { period: t(`tutorStats.current.${period.preset}`) });

  const compare = (now, then, format) => {
    if (then === null || then === undefined) return null;
    const amount = format(Math.abs(now - then));
    const key = amount === format(0) ? "same" : now > then ? "more" : "less";
    return t(`tutorStats.change.${key}`, { amount, period: t(`tutorStats.previous.${period.preset}`) });
  };

  const { rating } = reviews;
  return (
    <div className="grid grid-cols-2 gap-[var(--space-2)] lg:grid-cols-[2fr_1fr_1fr_1fr]">
      <div className="col-span-2 flex flex-wrap items-end justify-between gap-x-[var(--space-4)] gap-y-[var(--space-2)] rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)] lg:col-span-1">
        <MetricCard
          size="lg"
          className="border-0 p-0 sm:p-0"
          label={label("earnings")}
          value={formatCurrency(current.earnings)}
          hint={t("tutorStats.cards.earningsHint", { received: formatCurrency(current.received), pending: formatCurrency(current.pending) })}
          change={compare(current.earnings, previous?.earnings, formatCurrency)}
        />
        <Trend bars={bars} />
      </div>
      <MetricCard
        label={label("sessions")}
        value={current.sessions}
        hint={t("tutorStats.cards.sessionsHint")}
        change={compare(current.sessions, previous?.sessions, String)}
      />
      <MetricCard
        label={label("hours")}
        value={hours(current.hours)}
        hint={t("tutorStats.cards.hoursHint")}
        change={compare(current.hours, previous?.hours, hours)}
      />
      <MetricCard
        className="col-span-2 lg:col-span-1"
        label={label("rating")}
        loading={reviews.loading}
        value={rating?.average != null ? decimal(rating.average) : null}
        empty={t(`tutorStats.cards.${reviews.failed ? "ratingError" : "noRating"}`)}
        hint={rating?.total > 0 ? t(`tutorStats.cards.${rating.total === 1 ? "reviews_one" : "reviews_other"}`, { count: rating.total }) : null}
        change={rating?.average != null ? compare(rating.average, reviews.before?.average, decimal) : null}
      />
    </div>
  );
}
