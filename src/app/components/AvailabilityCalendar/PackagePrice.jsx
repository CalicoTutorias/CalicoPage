'use client';

import { useI18n } from '@/lib/i18n';
import { prepaidPurchase } from '@/shared/payments/prepaid-package';

/** The total of a package with a tutor, next to what those hours cost without it. */
export default function PackagePrice({ pricePerHour, hours }) {
  const { t, formatCurrency } = useI18n();
  const money = prepaidPurchase({ pricePerHour, hours });
  if (!money) return null;
  return (
    <span className="inline-flex flex-col items-end sm:flex-row sm:items-baseline sm:gap-x-1.5">
      <span className="text-[length:var(--type-caption)] font-normal text-[var(--calico-body-muted)]">
        <span className="sr-only">{t('packages.picker.before')} </span>
        <s>{formatCurrency(money.originalAmount)}</s>
      </span>
      {' '}
      <span className="font-semibold text-[var(--calico-ink)]">{t('packages.picker.total', { price: formatCurrency(money.amount), hours })}</span>
    </span>
  );
}
