"use client";

import React from "react";
import { useI18n } from "../../lib/i18n";

/**
 * Selector ES/EN compacto (segmented).
 * @param {"default"|"onDark"} variant — `onDark` para fondos oscuros (footer).
 */
export default function LocaleSwitcher({ className = "", variant = "default" }) {
  const { locale, setLocale } = useI18n();

  const shell =
    variant === "onDark"
      ? "border border-white/15 bg-white/[0.08] text-white/75 shadow-none"
      : "border border-white/80 bg-white/95 text-[var(--calico-orange-text)]/70 shadow-sm backdrop-blur-sm";

  const active =
    variant === "onDark"
      ? "bg-white text-stone-900"
      : "bg-[var(--calico-orange-tint)] text-[var(--calico-orange-text-hover)] ring-1 ring-[var(--calico-orange)]/50";

  const idle =
    variant === "onDark"
      ? "hover:bg-white/[0.12] hover:text-white"
      : "hover:bg-[var(--calico-orange-tint)]/60 hover:text-[var(--calico-orange-text-hover)]";

  return (
    <div
      className={`inline-flex items-center rounded-full p-0.5 text-[11px] font-semibold tracking-wide ${shell} ${className}`.trim()}
      role="group"
      aria-label="Idioma / Language"
    >
      {/* eslint-disable-next-line no-restricted-syntax -- half of the language switch, not an action */}
      <button
        type="button"
        onClick={() => setLocale("es")}
        aria-pressed={locale === "es"}
        title="Español"
        className={`rounded-full px-2 py-1 transition-colors ${locale === "es" ? active : idle}`}
      >
        ES
      </button>
      {/* eslint-disable-next-line no-restricted-syntax -- half of the language switch, not an action */}
      <button
        type="button"
        onClick={() => setLocale("en")}
        aria-pressed={locale === "en"}
        title="English"
        className={`rounded-full px-2 py-1 transition-colors ${locale === "en" ? active : idle}`}
      >
        EN
      </button>
    </div>
  );
}
