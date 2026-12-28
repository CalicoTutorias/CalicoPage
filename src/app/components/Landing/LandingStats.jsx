"use client";

import { useEffect, useState } from "react";
import { landingFigures } from "@/shared/marketing/landing-figures";
import { LandingService } from "../../services/core/LandingService";
import { useI18n } from "../../../lib/i18n";
import styles from "./Landing.module.css";

/** Real totals from the database, each one only above its minimum. Nothing until they load, or if they fail. */
export default function LandingStats() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let active = true;
    LandingService.getStats().then((data) => { if (active) setStats(data); });
    return () => { active = false; };
  }, []);

  const figures = landingFigures(stats);
  if (figures.length === 0) return null;

  const number = (value, digits = 0) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

  return (
    <dl className={styles.stats} aria-label={t("landing.stats.title")}>
      {figures.map(({ key, value }) => (
        <div key={key} className={styles.stat}>
          <dt className={styles.statLabel}>{t(`landing.stats.${key}`, { count: number(stats.reviews) })}</dt>
          <dd className={styles.statValue}>{key === "rating" ? number(value, 1) : `${number(value)}+`}</dd>
        </div>
      ))}
    </dl>
  );
}
