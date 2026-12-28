"use client";

import {
  Calculator, Calendar, Cat, GraduationCap, Lightbulb, PawPrint, Pencil, Sigma, Star,
} from "lucide-react";
import AnimatedLogo from "../BrandMotion/AnimatedLogo";
import BrandPrint from "../BrandMotion/BrandPrint";
import { useI18n } from "../../../lib/i18n";
import styles from "./AuthBrandPanel.module.css";

const BENEFITS = [
  { key: "auth.brand.benefit1", Icon: GraduationCap },
  { key: "auth.brand.benefit2", Icon: Calendar },
  { key: "auth.brand.benefit3", Icon: Star },
];

/** The print behind the panel (see BrandPrint). */
const STAMPS = [
  { Icon: PawPrint, x: 6, y: 7, size: 36, tilt: -18 },
  { Icon: Sigma, x: 84, y: 12, size: 38, tilt: 10 },
  { Icon: Calculator, x: 44, y: 14, size: 36, tilt: -10 },
  { Icon: Pencil, x: 86, y: 68, size: 34, tilt: -24 },
  { Icon: Cat, x: 8, y: 87, size: 42, tilt: 12 },
  { Icon: Lightbulb, x: 52, y: 91, size: 32, tilt: 14 },
  { Icon: GraduationCap, x: 84, y: 84, size: 38, tilt: -8 },
];

/** The patch, as a fraction of the panel: free on its right on computers, on its bottom on phones.
 * The room left on that side is for the lighter patch. */
const SHAPES = {
  side: "M0 0H.69C.87 .07 .9 .22 .81 .34C.71 .47 .74 .55 .82 .66C.91 .79 .81 .94 .61 1H0Z",
  bottom: "M0 0H1V.62C.93 .85 .77 .91 .62 .77C.49 .65 .36 .67 .24 .79C.14 .89 .03 .85 0 .7Z",
};

function Patch({ shape, className }) {
  const id = `auth-patch-${shape}`;
  const clipPath = `url(#${id})`;
  return (
    <div className={`absolute inset-0 ${className}`} aria-hidden="true">
      <svg className="absolute size-0">
        <clipPath id={id} clipPathUnits="objectBoundingBox"><path d={SHAPES[shape]} /></clipPath>
      </svg>
      <div className={styles.shadow} data-shape={shape}>
        <div className="size-full bg-[var(--calico-orange)] opacity-30" style={{ clipPath }} />
      </div>
      <div className="absolute inset-0 bg-[var(--calico-orange)]" style={{ clipPath }}>
        <BrandPrint stamps={STAMPS} />
      </div>
    </div>
  );
}

/**
 * Brand side of login and register: an orange patch, like the ones of a calico
 * cat, with a lighter one that sways behind it. On phones it is a short strip,
 * so the form is visible without scrolling.
 *
 * The logo goes straight on the orange. Its letters are black; the C has orange
 * patches that would vanish, so a thin white edge draws its outline.
 */
export default function AuthBrandPanel() {
  const { t } = useI18n();

  return (
    <aside className="relative isolate flex flex-col items-center justify-center overflow-hidden px-[var(--space-3)] pb-14 pt-[var(--space-2)] text-[var(--calico-on-orange)] lg:w-[44%] lg:py-[var(--space-7)] lg:pl-[var(--space-5)] lg:pr-32 xl:pl-[var(--space-7)] xl:pr-40">
      <Patch shape="bottom" className="lg:hidden" />
      <Patch shape="side" className="max-lg:hidden" />

      <div className="relative z-10 flex w-full items-center gap-[var(--space-3)] lg:w-auto lg:flex-col lg:items-start">
        <AnimatedLogo
          label="Calico"
          className="w-28 shrink-0 sm:w-36 lg:-ml-6 lg:w-64 [&>span:first-child]:drop-shadow-[0_0_1.5px_var(--card)]"
        />
        <p className="text-[length:var(--type-body-sm)] font-semibold leading-[var(--leading-snug)] lg:text-[length:var(--type-body-lg)]">
          {t("auth.brand.tagline")}
        </p>
        <ul className="hidden flex-col gap-[var(--space-1)] text-[length:var(--type-label)] lg:flex">
          {BENEFITS.map(({ key, Icon }) => (
            <li key={key} className="flex items-center gap-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--card)]">
                <Icon className="size-4 text-[var(--calico-orange-text)]" aria-hidden="true" />
              </span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
