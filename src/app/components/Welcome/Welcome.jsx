"use client";

import { Calculator, Cat, FlaskConical, PawPrint, Pencil, Sigma } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import BrandPrint from "../BrandMotion/BrandPrint";
import { greetingLine } from "./greetingLine";
import YarnThread from "./YarnThread";
import styles from "./WelcomeBanner.module.css";

const DAY_MS = 24 * 60 * 60_000;

/** The print behind the greeting (see BrandPrint). */
const STAMPS = [
  { Icon: PawPrint, x: 38, y: 52, size: 28, tilt: -18 },
  { Icon: Sigma, x: 47, y: 12, size: 28, tilt: 10 },
  { Icon: Pencil, x: 59, y: 8, size: 26, tilt: -24 },
  { Icon: Cat, x: 72, y: 60, size: 30, tilt: 12 },
  { Icon: Calculator, x: 84, y: 8, size: 28, tilt: -10, phone: true },
  { Icon: FlaskConical, x: 94, y: 58, size: 28, tilt: 18 },
];

/**
 * Greeting at the top of both homes: a low strip with "Hola, …", one useful line
 * and a ball of yarn that rolls in once per visit. No buttons.
 *
 * `sessions`: the user's, to say which one is next; null while they load.
 * `line`: replaces that, already translated.
 */
export default function WelcomeBanner({ usuario, isTutor = false, sessions = null, line }) {
  const { t, locale, formatDate } = useI18n();
  const firstName = usuario?.trim().split(/\s+/)[0];

  const when = (value) => {
    const date = new Date(value);
    const isDay = (offset) => date.toDateString() === new Date(Date.now() + offset).toDateString();
    const day = isDay(0) ? t("welcome.today")
      : isDay(DAY_MS) ? t("welcome.tomorrow")
      : formatDate(date, { weekday: "long", day: "numeric", month: "long" });
    const hour = date.toLocaleTimeString(locale === "en" ? "en-US" : "es-CO", { hour: "numeric", minute: "2-digit" });
    return `${day}, ${hour}`;
  };

  const sessionLine = () => {
    const { key, session, count } = greetingLine(sessions, { isTutor });
    return t(`welcome.line.${key}`, {
      count,
      course: session?.course?.name ?? "",
      when: session && when(session.startTimestamp),
    });
  };

  return (
    <section className={styles.banner} data-role={isTutor ? "tutor" : "student"}>
      <BrandPrint stamps={STAMPS} />
      <YarnThread />
      <div className={`page-container ${styles.content}`}>
        <h1 className={styles.greeting}>
          {firstName ? t("welcome.greetingWithName", { name: firstName }) : t("welcome.greeting")}
        </h1>
        {/* The space is kept while the sessions load, so nothing below jumps. */}
        <p className={styles.line}>{line ?? (sessions ? sessionLine() : "\u00a0")}</p>
      </div>
    </section>
  );
}
