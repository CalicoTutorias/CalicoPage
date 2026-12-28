"use client";

import { useState } from "react";
import { FilterSelect, FilterTabs } from "@/components/ui/filters";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { addDays, formatDay } from "@/shared/metrics/period";
import { PRESETS, isValidRange, periodOf } from "../_lib/income";
import { useDays } from "./useDays";

function DateField({ label, ...props }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[length:var(--type-caption)] font-semibold text-[var(--calico-body-muted)]">
      {label}
      <Input
        type="date"
        className="h-11 rounded-[var(--radius-md)] border-[var(--calico-slate-300)] bg-[var(--card)] font-medium text-[var(--calico-ink)]"
        {...props}
      />
    </label>
  );
}

/** Period and course, and one sentence that says what is on the screen. */
export default function IncomeFilters({ filters, period, courses, onChange }) {
  const { t } = useI18n();
  const days = useDays();
  // What is typed. It only reaches the screen's filters once it is a period.
  const [draft, setDraft] = useState(null);

  const pickPreset = (preset) => {
    if (preset !== "custom") {
      onChange({ preset });
      return;
    }
    // Starts from the days on the screen; from "all", from this semester.
    const { from, to } = period.from ? period : periodOf("semester");
    const custom = { from: formatDay(from), to: formatDay(addDays(to, -1)) };
    setDraft(custom);
    onChange({ preset, custom });
  };

  const typeDate = (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (isValidRange(next)) onChange({ custom: next });
  };

  const course = courses.find(({ value }) => value === filters.courseId);
  const scope = course ? t("tutorStats.summary.course", { course: course.label }) : t("tutorStats.summary.allCourses");
  const custom = filters.preset === "custom";
  const invalid = custom && !isValidRange(draft);

  return (
    <div role="group" aria-label={t("tutorStats.filters.label")} className="flex min-w-0 flex-col gap-[var(--space-2)]">
      <FilterTabs
        label={t("tutorStats.filters.period")}
        value={filters.preset}
        onChange={pickPreset}
        options={PRESETS.map((preset) => ({ value: preset, label: t(`tutorStats.periods.${preset}`) }))}
      />
      <div className="grid grid-cols-2 gap-[var(--space-2)] sm:grid-cols-[minmax(0,16rem)_repeat(2,minmax(0,10rem))]">
        <FilterSelect
          className="col-span-2 sm:col-span-1"
          label={t("tutorStats.filters.course")}
          value={filters.courseId}
          onChange={(courseId) => onChange({ courseId })}
          options={[{ value: "", label: t("tutorStats.filters.allCourses") }, ...courses]}
        />
        {custom && (
          <>
            <DateField label={t("common.from")} value={draft.from} aria-invalid={invalid || undefined} onChange={(e) => typeDate({ from: e.target.value })} />
            <DateField label={t("common.to")} value={draft.to} aria-invalid={invalid || undefined} onChange={(e) => typeDate({ to: e.target.value })} />
          </>
        )}
      </div>
      {invalid && (
        <p role="alert" className="text-[length:var(--type-caption)] text-[var(--calico-danger-strong)]">{t("tutorStats.filters.invalidRange")}</p>
      )}
      <p aria-live="polite" className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
        {period.from
          ? t("tutorStats.summary.range", { days: days.period(period.from, period.to), scope })
          : t("tutorStats.summary.all", { scope })}
      </p>
    </div>
  );
}
