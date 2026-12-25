"use client";

import { useEffect, useState } from "react";
import { LandingService } from "../../services/core/LandingService";
import { useI18n } from "../../../lib/i18n";
import styles from "./Landing.module.css";

/** Real totals from the database. Shows nothing until they load, or if they fail. */
export default function LandingStats() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let active = true;
    LandingService.getStats().then((data) => { if (active) setStats(data); });
    return () => { active = false; };
  }, []);

  if (!stats) return null;

  const number = (value, digits = 0) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  const items = [
    { key: "students", value: stats.students, text: number(stats.students) },
    { key: "rating", value: stats.reviews, text: number(stats.rating, 1) },
    { key: "tutors", value: stats.tutors, text: number(stats.tutors) },
    { key: "courses", value: stats.courses, text: number(stats.courses) },
  ].filter(({ value }) => value > 0);

  return (
    <dl className={styles.stats}>
      {items.map(({ key, text }) => (
        <div key={key} className={styles.stat}>
          <dt className={styles.statLabel}>{t(`landing.stats.${key}`, { count: number(stats.reviews) })}</dt>
          <dd className={styles.statValue}>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
