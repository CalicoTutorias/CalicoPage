"use client";

import {
  Calculator, Calendar, Cat, GraduationCap, Lightbulb, PawPrint, Pencil, Sigma, Star,
} from "lucide-react";
import AnimatedLogo from "../BrandMotion/AnimatedLogo";
import BrandPrint from "../BrandMotion/BrandPrint";
import { useI18n } from "../../../lib/i18n";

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

/**
 * Orange brand panel shared by login and register: a side of the screen on
 * computers, a short strip on phones so the form is visible without scrolling.
 *
 * The logo goes straight on the orange. Its letters are black; the C has orange
 * patches that would vanish, so a thin white edge draws its outline.
 */
export default function AuthBrandPanel() {
  const { t } = useI18n();

  return (
    <aside className="relative isolate flex flex-col items-center justify-center overflow-hidden bg-[var(--calico-orange)] px-[var(--space-3)] py-[var(--space-2)] text-[var(--calico-on-orange)] lg:w-2/5 lg:px-[var(--space-6)] lg:py-[var(--space-7)]">
      <BrandPrint stamps={STAMPS} />

      <div className="relative z-10 flex w-full max-w-md items-center gap-[var(--space-3)] lg:flex-col lg:items-start">
        <AnimatedLogo
          label="Calico"
          className="w-28 shrink-0 sm:w-36 lg:-ml-6 lg:w-64 [&>span:first-child]:drop-shadow-[0_0_1.5px_var(--card)]"
        />
        <p className="text-[length:var(--type-body-sm)] font-semibold leading-[var(--leading-snug)] lg:text-[length:var(--type-h3)]">
          {t("auth.brand.tagline")}
        </p>
        <p className="hidden text-[length:var(--type-body-sm)] lg:block">{t("auth.brand.pitch")}</p>
        <ul className="mt-[var(--space-2)] hidden w-full flex-col gap-[var(--space-2)] text-[length:var(--type-body-sm)] lg:flex">
          {BENEFITS.map(({ key, Icon }) => (
            <li key={key} className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--card)]">
                <Icon className="size-5 text-[var(--calico-orange-text)]" aria-hidden="true" />
              </span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
