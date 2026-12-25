"use client";

import Link from "next/link";
import {
  BookOpen, Calculator, CalendarPlus, Cat, FlaskConical, GraduationCap, Lightbulb, PawPrint, Pencil, Sigma,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import AnimatedLogo from "./AnimatedLogo";
import YarnThread from "./YarnThread";
import styles from "./WelcomeBanner.module.css";

/** The print behind the greeting: position in % of the banner, size in px, tilt in degrees.
    `phone`: also on small screens, where the rest would sit under the text. */
const STAMPS = [
  { Icon: PawPrint, x: 4, y: 12, size: 34, tilt: -18 },
  { Icon: Sigma, x: 17, y: 78, size: 38, tilt: 10, phone: true },
  { Icon: BookOpen, x: 25, y: 9, size: 36, tilt: 8 },
  { Icon: Pencil, x: 36, y: 74, size: 32, tilt: -24, phone: true },
  { Icon: Cat, x: 41, y: 9, size: 40, tilt: 12 },
  { Icon: Calculator, x: 51, y: 60, size: 36, tilt: -10 },
  { Icon: Lightbulb, x: 3, y: 62, size: 30, tilt: 14 },
  { Icon: FlaskConical, x: 57, y: 8, size: 34, tilt: 18, phone: true },
  { Icon: GraduationCap, x: 47, y: 34, size: 38, tilt: -8 },
];

/**
 * Greeting at the top of both homes. The scene plays once per visit: a ball of
 * yarn rolls along the bottom, Calico's tail draws itself into the C and the
 * rest of the name pops up. The greeting and the button never wait for it, and
 * with reduced motion everything is simply in place.
 */
export default function WelcomeBanner({ usuario, isTutor = false }) {
  const { t } = useI18n();
  const firstName = usuario?.trim().split(/\s+/)[0];

  return (
    <section className={styles.banner} data-role={isTutor ? "tutor" : "student"}>
      <div className={styles.print} aria-hidden="true">
        {STAMPS.map(({ Icon, x, y, size, tilt, phone }, index) => (
          <span
            key={index}
            className={styles.stamp}
            data-phone={phone}
            style={{ left: `${x}%`, top: `${y}%`, "--tilt": `${tilt}deg`, "--order": index }}
          >
            <Icon size={size} strokeWidth={1.75} />
          </span>
        ))}
      </div>

      <div className={styles.stage} aria-hidden="true" />
      <YarnThread />

      <div className={styles.content}>
        <div className={styles.text}>
          <h1 className={styles.greeting}>
            {firstName ? t("welcome.greetingWithName", { name: firstName }) : t("welcome.greeting")}
          </h1>
          <p className={styles.subtitle}>
            {isTutor ? t("welcome.tutorSubtitle") : t("studentHome.needHelpText")}
          </p>
          {!isTutor && (
            <Button asChild variant="outline" size="xl" className={styles.action}>
              <Link href={routes.SEARCH_TUTORS}>
                <CalendarPlus aria-hidden="true" />
                {t("studentHome.bookSession")}
              </Link>
            </Button>
          )}
        </div>
        <AnimatedLogo />
      </div>
    </section>
  );
}
