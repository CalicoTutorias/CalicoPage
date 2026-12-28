"use client";

import React from 'react';
import { Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { formatPackageHours } from '../../components/PackageOffer/packageFormat';

/**
 * In place of the Wompi card when the student has a prepaid package with this
 * tutor and course: what the session takes from it. With `inUse` false it only
 * reminds them of the hours they have.
 */
export default function PackageHoursBox({ pkg, minutes, inUse, onToggle, disabled }) {
  const { t, locale } = useI18n();
  const hours = (m) => formatPackageHours(m, locale);
  return (
    <div data-testid="package-hours-box" className="rounded-lg border border-[var(--calico-slate-200)] bg-[var(--calico-orange-soft)] p-4 text-sm text-[var(--calico-slate-700)] flex flex-col gap-2">
      {inUse && (
        <h3 className="flex items-center gap-2 font-semibold text-[var(--calico-ink)]">
          <Layers className="w-4 h-4 shrink-0 text-[var(--calico-orange-text)]" aria-hidden="true" />
          {t('packages.booking.title')}
        </h3>
      )}
      <p>
        {inUse
          ? t('packages.booking.body', { hours: hours(minutes), left: hours(pkg.remainingMinutes - minutes), total: hours(pkg.hours * 60) })
          : t('packages.booking.available', { left: hours(pkg.remainingMinutes) })}
      </p>
      <Button type="button" variant="secondary" size="sm" className="self-start" onClick={onToggle} disabled={disabled}>
        {t(inUse ? 'packages.booking.payApart' : 'packages.booking.usePackage')}
      </Button>
    </div>
  );
}
