"use client";

import { useI18n } from "@/lib/i18n";
import { addDays } from "@/shared/metrics/period";

const DAY = { day: "numeric", month: "short", timeZone: "UTC" };
const FULL_DAY = { ...DAY, year: "numeric" };

/** Texts of days that stand for a Bogotá calendar day (UTC midnights, `to` exclusive). */
export function useDays() {
  const { t, formatDate } = useI18n();

  const day = (date) => formatDate(date, FULL_DAY);
  /** The days of a period: "Del 1 de jul al 31 de dic de 2026". */
  const period = (from, to) => {
    const last = addDays(to, -1);
    if (last <= from) return day(from);
    const sameYear = from.getUTCFullYear() === last.getUTCFullYear();
    return t("tutorStats.summary.days", { from: formatDate(from, sameYear ? DAY : FULL_DAY), to: day(last) });
  };
  /** A bar: "1 – 7 de dic" or "dic", with the year only when the bars span several. */
  const bucket = ({ from, to }, size, bars) => {
    if (size === "month") {
      const oneYear = bars[0].from.getUTCFullYear() === bars[bars.length - 1].from.getUTCFullYear();
      return formatDate(from, { month: "short", ...(!oneYear && { year: "numeric" }), timeZone: "UTC" });
    }
    const last = addDays(to, -1);
    if (last <= from) return formatDate(from, DAY);
    const sameMonth = from.getUTCMonth() === last.getUTCMonth();
    return t("tutorStats.range", {
      from: sameMonth ? from.getUTCDate() : formatDate(from, DAY),
      to: formatDate(last, DAY),
    });
  };

  return { day, period, bucket };
}
