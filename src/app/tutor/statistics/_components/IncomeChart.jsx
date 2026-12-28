"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { useDays } from "./useDays";

/** Earnings per week or month. Each bar with money filters the history below. */
export default function IncomeChart({ bars, bucket, picked, onPick }) {
  const { t, locale, formatCurrency } = useI18n();
  const days = useDays();
  const scrollRef = useRef(null);

  // Many months do not fit on a phone: start at the most recent ones.
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [bars]);

  const max = Math.max(...bars.map(({ amount }) => amount));
  const short = new Intl.NumberFormat(locale === "en" ? "en-US" : "es-CO", { notation: "compact", maximumFractionDigits: 1 });

  return (
    <figure className="min-w-0">
      <figcaption className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
        {t(`tutorStats.chart.${bucket}`)}
      </figcaption>
      <div ref={scrollRef} className="mt-[var(--space-2)] overflow-x-auto pb-1">
        <ul className="flex min-w-full gap-0.5">
          {bars.map((bar) => {
            const name = days.bucket(bar, bucket, bars);
            const active = picked === bar.key;
            return (
              <li key={bar.key} className="min-w-12 flex-1">
                {/* eslint-disable-next-line no-restricted-syntax -- a bar of the chart */}
                <button
                  type="button"
                  disabled={bar.amount === 0}
                  aria-pressed={active}
                  aria-label={t("tutorStats.chart.bar", { period: name, amount: formatCurrency(bar.amount) })}
                  title={`${name}: ${formatCurrency(bar.amount)}`}
                  onClick={() => onPick(active ? null : bar.key)}
                  className="group flex w-full cursor-pointer flex-col items-stretch gap-1 rounded-[var(--radius-xs)] px-1 pt-1 text-center text-[length:var(--type-xs)] text-[var(--calico-body-muted)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--role-text)] disabled:cursor-default"
                >
                  <span className="flex h-40 flex-col justify-end border-b border-[var(--calico-slate-300)]">
                    {bar.amount > 0 && (
                      <>
                        <span className="mb-1 font-semibold text-[var(--calico-ink)]">{short.format(bar.amount)}</span>
                        <span
                          style={{ height: `${(bar.amount / max) * 82}%` }}
                          className={cn(
                            "mx-auto block min-h-1 w-full max-w-10 shrink-0 rounded-t-[4px] bg-[var(--role-solid)] transition-opacity group-hover:bg-[var(--role-solid-hover)] motion-reduce:transition-none",
                            picked && !active && "opacity-40",
                          )}
                        />
                      </>
                    )}
                  </span>
                  <span className={cn("leading-[var(--leading-snug)]", active && "font-semibold text-[var(--calico-ink)]")}>{name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}
