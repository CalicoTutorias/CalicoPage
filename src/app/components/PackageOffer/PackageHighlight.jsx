"use client";

import React, { useId } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import CalicoCat from '../BrandMotion/CalicoCat';
import { useI18n } from '../../../lib/i18n';
import { PACKAGE_TIER_RANGES } from '@/shared/payments/package-math';
import routes from '@/routes';
import PackageHowButton from './PackageHowButton';

/**
 * Hour packages on the first screen a student sees (the landing and their
 * home): a slim strip with the discount of each tier. The way forward is to
 * choose a course, where the hours are picked; how they work opens in a window.
 */
export default function PackageHighlight({ className = '' }) {
  const { t } = useI18n();
  const titleId = useId();
  const best = Math.max(...PACKAGE_TIER_RANGES.map((tier) => tier.discountPercent));

  return (
    <section
      aria-labelledby={titleId}
      data-testid="package-highlight"
      className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-[color-mix(in_srgb,var(--calico-orange)_14%,var(--card))] px-5 py-3 text-left ${className}`}
    >
      <CalicoCat scene="packages" move="none" className="shrink-0 [--cat-height:4.5rem]" />
      <div className="min-w-0 flex-1 basis-48">
        <h2 id={titleId} className="text-base font-bold text-[var(--calico-ink)]">
          {t('packages.highlight.title', { percent: best })}
        </h2>
        <ul className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-[var(--calico-slate-700)]">
          {PACKAGE_TIER_RANGES.map((tier) => (
            <li key={tier.minHours}>
              {t('packages.highlight.tier', {
                hours: t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours }),
                percent: tier.discountPercent,
              })}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:w-auto">
        <PackageHowButton />
        <Button asChild variant="primary" className="w-full sm:w-auto">
          <Link href={routes.SEARCH_TUTORS}>{t('packages.highlight.choose')}</Link>
        </Button>
      </div>
    </section>
  );
}
