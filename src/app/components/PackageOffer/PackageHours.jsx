"use client";

import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { PACKAGE_MAX_HOURS, PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, tierForHours } from '@/shared/payments/package-math';

/** The hours of a package, one by one. */
export function HoursStepper({ hours, onChange, disabled = false }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('packages.buy.hours')} className="flex items-center gap-1">
      <Button type="button" variant="icon" aria-label={t('packages.buy.less')} disabled={disabled || hours <= PACKAGE_MIN_HOURS} onClick={() => onChange(hours - 1)}>
        <Minus aria-hidden="true" />
      </Button>
      <span aria-live="polite" className="min-w-16 text-center text-2xl font-bold tabular-nums text-[var(--calico-ink)]">
        {t('packages.buy.hoursValue', { hours })}
      </span>
      <Button type="button" variant="icon" aria-label={t('packages.buy.more')} disabled={disabled || hours >= PACKAGE_MAX_HOURS} onClick={() => onChange(hours + 1)}>
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}

/** Picks the hours of a package: one by one, or straight to where each discount starts. */
export default function PackageHours({ hours, onChange, disabled = false }) {
  const { t } = useI18n();
  const { minHours } = tierForHours(hours);

  return (
    <div className="flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-2">
      <HoursStepper hours={hours} onChange={onChange} disabled={disabled} />
      <div className="flex flex-wrap gap-2">
        {PACKAGE_TIER_RANGES.map((tier) => {
          const active = tier.minHours === minHours;
          return (
            <Button
              key={tier.minHours}
              type="button"
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(tier.minHours)}
            >
              {t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours })}
              {' · '}
              {t('packages.highlight.tierOff', { percent: tier.discountPercent })}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
