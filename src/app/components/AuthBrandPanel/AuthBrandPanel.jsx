"use client";

import {
  BookOpen, Calculator, Calendar, Cat, GraduationCap, Lightbulb, PawPrint, Pencil, Sigma, Star,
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
  { Icon: BookOpen, x: 46, y: 5, size: 36, tilt: 8 },
  { Icon: Sigma, x: 84, y: 12, size: 38, tilt: 10 },
  { Icon: Calculator, x: 4, y: 46, size: 36, tilt: -10 },
  { Icon: Pencil, x: 88, y: 50, size: 34, tilt: -24 },
  { Icon: Cat, x: 8, y: 87, size: 42, tilt: 12 },
  { Icon: Lightbulb, x: 52, y: 91, size: 32, tilt: 14 },
  { Icon: GraduationCap, x: 84, y: 84, size: 38, tilt: -8 },
];

/**
 * Orange brand panel shared by login and register: half the screen on desktop,
 * a short strip on phones so the form is visible without scrolling.
 */
export default function AuthBrandPanel() {
  const { t } = useI18n();

  return (
    <aside className="relative isolate overflow-hidden flex flex-col items-center justify-center bg-[var(--calico-orange)] text-[var(--calico-on-orange)] px-6 py-5 lg:w-1/2 lg:py-16 lg:px-16">
      <BrandPrint stamps={STAMPS} />

      <div className="relative z-10 flex items-center gap-4 lg:flex-col lg:items-start lg:gap-0 max-w-md w-full">
        <span className="flex-shrink-0 rounded-[2rem] bg-white px-2 lg:px-6 lg:py-2">
          <AnimatedLogo label="Calico" className="w-28 sm:w-36 lg:w-80 xl:w-96" />
        </span>
        <p className="text-base sm:text-lg lg:text-4xl font-bold lg:mt-6 leading-tight">
          {t("auth.brand.tagline")}
        </p>
        <p className="hidden lg:block mt-4 text-base">{t("auth.brand.pitch")}</p>
        <ul className="hidden lg:flex flex-col gap-4 mt-8 text-base w-full">
          {BENEFITS.map(({ key, Icon }) => (
            <li key={key} className="flex items-center gap-3">
              <span className="flex items-center justify-center w-11 h-11 rounded-full bg-white flex-shrink-0">
                <Icon className="w-5 h-5 text-[var(--calico-orange-text)]" aria-hidden="true" />
              </span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
