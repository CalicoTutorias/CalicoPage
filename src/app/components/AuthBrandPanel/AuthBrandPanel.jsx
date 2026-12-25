"use client";

import Image from "next/image";
import { GraduationCap, Calendar, Star } from "lucide-react";
import CalicoLogo from "../../../../public/CalicoLogo.png";
import { useI18n } from "../../../lib/i18n";

const BENEFITS = [
  { key: "auth.brand.benefit1", Icon: GraduationCap },
  { key: "auth.brand.benefit2", Icon: Calendar },
  { key: "auth.brand.benefit3", Icon: Star },
];

/**
 * Orange brand panel shared by login and register: half the screen on desktop,
 * a short strip on phones so the form is visible without scrolling.
 */
export default function AuthBrandPanel() {
  const { t } = useI18n();

  return (
    <aside className="relative overflow-hidden flex flex-col items-center justify-center bg-[var(--calico-orange)] text-[var(--calico-on-orange)] px-6 py-5 lg:w-1/2 lg:py-16 lg:px-16">
      <div aria-hidden="true" className="hidden lg:block absolute -top-32 -left-32 w-[28rem] h-[28rem] rounded-full bg-white/10 pointer-events-none" />
      <div aria-hidden="true" className="hidden lg:block absolute -bottom-40 -right-32 w-[26rem] h-[26rem] rounded-full bg-white/10 pointer-events-none" />

      <div className="relative z-10 flex items-center gap-4 lg:flex-col lg:items-start lg:gap-0 max-w-md w-full">
        <Image
          src={CalicoLogo}
          alt="Calico"
          className="w-28 sm:w-36 lg:w-80 xl:w-96 h-auto flex-shrink-0 lg:-ml-8"
          priority
        />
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
