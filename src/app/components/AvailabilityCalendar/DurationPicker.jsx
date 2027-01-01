'use client';

import { useState } from 'react';
import { FilterTabs } from '@/components/ui/filters';
import { useI18n } from '@/lib/i18n';
import { HoursStepper } from '@/app/components/PackageOffer/PackageHours';
import PackageHowButton from '@/app/components/PackageOffer/PackageHowButton';
import { PACKAGE_DAY } from '@/app/components/PackageOffer/packageFormat';
import { PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, tierForHours } from '@/shared/payments/package-math';
import { prepaidExpiresAt } from '@/shared/payments/prepaid-package';

/** The option that opens the hours of a package, next to the lengths of a session. */
const PACKAGE = 'package';

/** What applies to these hours: the discount, until when they can be used and how to pay even less. */
function PackageRule({ hours }) {
  const { t, formatDate } = useI18n();
  const [lastDay] = useState(() => new Date(prepaidExpiresAt(new Date()).getTime() - 1));
  const next = PACKAGE_TIER_RANGES.find((tier) => tier.minHours > hours);

  return (
    <div className="flex flex-col items-start gap-1">
      <div role="status">
        <p className="font-semibold">{t('packages.picker.applied', { percent: tierForHours(hours).discountPercent })}</p>
        <p>{t('packages.picker.description', { hours, date: formatDate(lastDay, PACKAGE_DAY) })}</p>
        {next && <p>{t('packages.picker.next', { hours: next.minHours, percent: next.discountPercent })}</p>}
      </div>
      <PackageHowButton lastDay={lastDay} />
    </div>
  );
}

/**
 * How long: one session, or several hours. From PACKAGE_MIN_HOURS on they are a
 * package, with its discount.
 *
 * @param {object} props
 * @param {number[]} props.durations   lengths of one session, in minutes
 * @param {number} props.minutes
 * @param {number|null} props.packageHours   null: one session
 * @param {boolean} props.withPackages   whether someone sells packages here
 * @param {(change: { minutes?: number, hours: number|null }) => void} props.onChange
 */
export default function DurationPicker({ durations, minutes, packageHours, withPackages, onChange }) {
  const { t } = useI18n();
  const options = durations.map((value) => ({ value, label: t(`availability.calendar.duration.options.${value}`) }));
  if (withPackages) options.push({ value: PACKAGE, label: t('packageHours.from', { min: PACKAGE_MIN_HOURS }) });
  if (options.length < 2) return null;

  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]" aria-hidden="true">
          {t('availability.calendar.duration.label')}
        </span>
        <FilterTabs
          label={t('availability.calendar.duration.label')}
          value={packageHours ? PACKAGE : minutes}
          onChange={(value) => onChange(value === PACKAGE ? { hours: PACKAGE_MIN_HOURS } : { minutes: value, hours: null })}
          options={options}
        />
      </div>
      {packageHours && (
        <div className="rounded-[var(--radius-md)] bg-[var(--role-soft)] px-[var(--space-3)] py-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
          <HoursStepper hours={packageHours} onChange={(hours) => onChange({ hours })} />
          <PackageRule hours={packageHours} />
        </div>
      )}
    </div>
  );
}
