"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CalendarClock, CalendarSync, ShieldCheck, Star, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import CalicoCat from "../BrandMotion/CalicoCat";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import styles from "./Landing.module.css";

const TURN_MS = 5000;

const VIEWS = {
  // Browsing asks for no account; teaching does from the start.
  student: { texts: "forStudents", icons: [BadgeCheck, CalendarClock, Users, ShieldCheck], href: routes.SEARCH_TUTORS },
  tutor: { texts: "forTutors", icons: [Wallet, CalendarClock, Star, CalendarSync], href: routes.REGISTER },
};

/**
 * Four benefits that light up one after another, and the cat changes with each.
 * They wait while the pointer or the focus is on them, stop for good once one is
 * picked, and never move on their own with reduced motion. Each card shows its
 * title; the description opens under the pointer or with the keyboard, and on a
 * touch screen when it is picked. `view`: "student" or "tutor".
 */
export default function Benefits({ view }) {
  const { t } = useI18n();
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [picked, setPicked] = useState(false);
  const { texts, icons, href } = VIEWS[view];
  const moving = !hovered && !focused && !picked;

  useEffect(() => {
    if (!moving || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = setInterval(() => setActive((current) => (current + 1) % icons.length), TURN_MS);
    return () => clearInterval(timer);
  }, [moving, icons.length]);

  const pick = (index) => {
    setActive(index);
    setPicked(true);
  };

  return (
    <div className={styles.toggleContent}>
      <div className={styles.toggleTextSide}>
        <h2 className={styles.toggleHeading}>{t(`landing.${texts}.title`)}</h2>
        <p className={styles.toggleSubtitle}>{t(`landing.${texts}.subtitle`)}</p>
        <Button asChild tone={view} size="lg" className="self-start">
          <Link href={href}>{t(`landing.${texts}.cta`)}</Link>
        </Button>
      </div>

      <div className={styles.toggleVisual}>
        {/* A new key replays the hop with each benefit. */}
        <CalicoCat key={active} scene={`${view}Benefit${active + 1}`} className={styles.toggleMascot} />
      </div>

      <ul
        className={styles.benefits}
        // A finger also "enters", and never leaves: only a mouse counts.
        onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setFocused(false)}
      >
        {icons.map((Icon, index) => (
          <li key={index}>
            {/* The whole card is the control: not one of the looks of <Button>. */}
            {/* eslint-disable-next-line no-restricted-syntax -- a whole card that can be picked */}
            <button
              type="button"
              className={styles.benefit}
              aria-pressed={index === active}
              data-picked={(picked && index === active) || undefined}
              onClick={() => pick(index)}
            >
              <span className={styles.benefitIcon}><Icon aria-hidden="true" /></span>
              <span className={styles.benefitTitle}>{t(`landing.${texts}.benefit${index + 1}.title`)}</span>
              <span className={styles.benefitText}>
                <span>{t(`landing.${texts}.benefit${index + 1}.text`)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
