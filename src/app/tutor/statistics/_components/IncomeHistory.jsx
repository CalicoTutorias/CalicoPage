"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { commissionPctOf } from "@/shared/payments/fees";
import { bogotaToday } from "@/shared/metrics/period";
import { summarize } from "../_lib/income";
import IncomeChart from "./IncomeChart";
import { useDays } from "./useDays";

const PAGE_SIZE = 10;

/** The StatusBadge look of each tutorPayoutState (src/lib/payments/tutor-payout-state.js). */
const BADGE = {
  paid: "live",
  owed: "pending",
  under_review: "review",
  upcoming: "confirmed",
  awaiting_student: "pending",
  canceled: "canceled",
  failed: "canceled",
  not_applicable: "paused",
};
const NO_MONEY = new Set(["canceled", "failed", "not_applicable"]);

/**
 * What the tutor's share is made of: the commission the payment had when it was
 * created (15 % before 2027-1, 20 % after, a blend for a group) or the rule that
 * set it.
 */
function shareText(payment, t) {
  const text = (key, vars) => t(`tutorStats.transactions.${key}`, vars);
  if (payment.studentNoShow) return text(payment.prepaidHour ? "studentNoShowPackage" : "studentNoShow");
  if (payment.lateCancellation) return text(payment.prepaidHour ? "lateCancellationPackage" : "lateCancellation");

  const pct = commissionPctOf(payment);
  const rate = payment.groupSurcharge > 0 ? text("groupSession", { rate: pct }) : pct;
  const commission = payment.noShowPenalty
    ? text("noShowPenalty", { rate })
    : payment.discountAbsorber === "SHARED"
      ? text(payment.fromPackage ? "packageDiscountTutor" : "sharedCoupon", { rate })
      : payment.discountAbsorber === "MIXED"
        ? text(payment.fromPackage ? "packageDiscount" : "splitCoupon", { rate })
        : rate;
  return text("commission", { commission });
}

function Row({ entry }) {
  const { t, formatCurrency } = useI18n();
  const days = useDays();
  const { payment, state } = entry;

  const owedLate = payment.lateCancellation && state === "owed";
  const explanation = state === "paid" && payment.tutorPayoutAt
    ? t("tutorStats.transactions.paidOn", { date: days.day(bogotaToday(new Date(payment.tutorPayoutAt))) })
    : t(`tutorStats.transactions.payoutHint.${owedLate ? (payment.prepaidHour ? "owedLateCancellationPackage" : "owedLateCancellation") : state}`);

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-[var(--space-3)] gap-y-1 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] p-[var(--space-2)] md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_7rem] md:rounded-none md:border-0 md:border-t md:px-0">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)]">
          {payment.course || t("tutorStats.transactions.courseFallback")}
        </p>
        <p className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
          {[days.day(entry.day), payment.studentName].filter(Boolean).join(" · ")}
        </p>
      </div>
      <p
        className={cn(
          "text-right text-[length:var(--type-body-sm)] tabular-nums md:order-last",
          entry.earned ? "font-bold text-[var(--calico-ink)]" : "text-[var(--calico-body-muted)]",
        )}
      >
        {/* A canceled session keeps its price stored, but owes nothing. */}
        {formatCurrency(NO_MONEY.has(state) ? 0 : entry.amount)}
      </p>
      <div className="col-span-2 flex min-w-0 flex-col items-start gap-1 text-[length:var(--type-caption)] text-[var(--calico-body-muted)] md:col-span-1">
        <StatusBadge status={BADGE[state]}>{t(`tutorStats.transactions.payoutState.${state}`)}</StatusBadge>
        <p>
          {explanation}
          {!NO_MONEY.has(state) && !owedLate && <> <span>{shareText(payment, t)}</span></>}
        </p>
      </div>
    </li>
  );
}

function Rows({ entries }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(PAGE_SIZE);
  return (
    <>
      <ul className="flex flex-col gap-[var(--space-1)] md:gap-0">
        {entries.slice(0, visible).map((entry) => <Row key={entry.id} entry={entry} />)}
      </ul>
      {entries.length > visible && (
        <Button variant="secondary" className="self-center" onClick={() => setVisible((n) => n + PAGE_SIZE)}>
          {t("tutorStats.transactions.showMore", { count: entries.length - visible })}
        </Button>
      )}
    </>
  );
}

/** Earnings per week or month and, below, the payments they come from. */
export default function IncomeHistory({ entries, hasPayments, bars, bucket, bar, onPick, onShowAll }) {
  const { t, formatCurrency } = useI18n();
  const days = useDays();
  const { earnings, count } = summarize(entries);

  return (
    <section
      aria-labelledby="income-history"
      className="flex min-w-0 flex-col gap-[var(--space-3)] rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]"
    >
      <h2 id="income-history" className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">
        {t("tutorStats.transactions.title")}
      </h2>

      {bars.length > 0 && <IncomeChart bars={bars} bucket={bucket} picked={bar?.key ?? null} onPick={onPick} />}

      {entries.length === 0 ? (
        <EmptyState
          scene="emptyPayments"
          title={t(`tutorStats.empty.${hasPayments ? "filteredTitle" : "title"}`)}
          text={hasPayments ? null : t("tutorStats.empty.text")}
          action={hasPayments && <Button variant="secondary" onClick={onShowAll}>{t("tutorStats.empty.showAll")}</Button>}
        />
      ) : (
        <>
          <div className="flex min-h-[var(--control-h-sm)] flex-wrap items-center justify-between gap-2">
            <p aria-live="polite" className="text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
              {bar && <strong>{days.bucket(bar, bucket, bars)}: </strong>}
              {t(`tutorStats.transactions.${["total_none", "total_one"][count] ?? "total_other"}`, { count, amount: formatCurrency(earnings) })}
            </p>
            {bar && <Button size="sm" variant="soft" onClick={() => onPick(null)}>{t("tutorStats.chart.clear")}</Button>}
          </div>
          {/* Another bar starts again from its first rows. */}
          <Rows key={bar?.key ?? "all"} entries={entries} />
        </>
      )}
    </section>
  );
}
