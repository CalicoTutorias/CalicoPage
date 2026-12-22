"use client";

import React, { useId } from 'react';
import Link from 'next/link';
import { Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { PACKAGE_TIER_RANGES } from '@/shared/payments/package-math';
import { isPurchaseOpen } from '@/shared/payments/prepaid-package';
import routes from '@/routes';

/**
 * Hour packages on the first screen a student sees (the landing and their
 * home): the discount of each tier and the way to choose a course.
 * `showRules`: link to the page that explains them. Never while purchases are
 * closed: a package set up over WhatsApp is paid session by session.
 */
export default function PackageHighlight({ className = '', showRules = true }) {
  const { t } = useI18n();
  const titleId = useId();
  const best = Math.max(...PACKAGE_TIER_RANGES.map((tier) => tier.discountPercent));

  return (
    <section
      aria-labelledby={titleId}
      data-testid="package-highlight"
      className={`rounded-2xl border border-[var(--calico-slate-200)] bg-white p-5 sm:p-6 text-left flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between ${className}`}
    >
      <div className="lg:max-w-sm">
        <h2 id={titleId} className="flex items-center gap-2 text-lg font-bold text-[var(--calico-ink)]">
          <Layers className="w-5 h-5 shrink-0 text-[var(--calico-orange-text)]" aria-hidden="true" />
          {t('packages.highlight.title', { percent: best })}
        </h2>
        <p className="mt-1 text-sm text-[var(--calico-slate-500)]">{t(isPurchaseOpen() ? 'packages.highlight.text' : 'packageOffer.subtitle')}</p>
      </div>

      <ul className="grid grid-cols-3 gap-2 sm:gap-3 lg:flex-1 lg:max-w-md">
        {PACKAGE_TIER_RANGES.map((tier) => (
          <li key={tier.minHours} className="rounded-xl bg-[var(--calico-orange-soft)] px-2 py-3 text-center">
            <span className="block text-sm font-bold text-[var(--calico-orange-text)] sm:text-base">
              {t('packages.highlight.tierOff', { percent: tier.discountPercent })}
            </span>
            <span className="block text-xs text-[var(--calico-slate-700)]">
              {t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours })}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
        <Button asChild variant="cta" size="lg">
          <Link href={routes.SEARCH_TUTORS}>{t('packages.highlight.choose')}</Link>
        </Button>
        {showRules && isPurchaseOpen() && (
          <Button asChild variant="outline" size="lg">
            <Link href={routes.PACKAGES}>{t('packages.highlight.how')}</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
