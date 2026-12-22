"use client";

import React, { useId } from 'react';
import { Layers } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../SupportFAB/supportConfig';
import { PACKAGE_TIER_RANGES, packagePricing } from '@/shared/payments/package-math';

/**
 * The hour packages as the student sees them: the discount of each tier and,
 * when the course price is known, what an hour ends up costing. Whoever renders
 * it checks first that the tutor accepts packages (`acceptsPackages`).
 *
 * Calico sets the package up over WhatsApp until it can be bought on the page
 * (plan F5-B, B7).
 *
 * @param {{ pricePerHour?: number|null, courseName?: string, tutorName?: string }} props
 */
export default function PackageOffer({ pricePerHour = null, courseName = '', tutorName = '' }) {
  const { t, formatCurrency } = useI18n();
  const titleId = useId();
  const price = Number(pricePerHour) > 0 ? Number(pricePerHour) : null;
  const message = courseName && tutorName
    ? t('packageOffer.message.tutor', { course: courseName, tutor: tutorName })
    : courseName ? t('packageOffer.message.course', { course: courseName }) : t('packageOffer.message.any');

  return (
    <section
      aria-labelledby={titleId}
      data-testid="package-offer"
      className="rounded-2xl border border-[var(--calico-slate-200)] bg-white p-4 flex flex-col gap-3"
    >
      <div>
        <h2 id={titleId} className="flex items-center gap-2 text-base font-bold text-[var(--calico-ink)]">
          <Layers className="w-4 h-4 shrink-0 text-[var(--calico-orange-text)]" aria-hidden="true" />
          {t('packageOffer.title')}
        </h2>
        <p className="text-sm text-[var(--calico-slate-500)]">{t('packageOffer.subtitle')}</p>
      </div>

      <ul className="flex flex-col divide-y divide-[var(--calico-slate-100)]">
        {PACKAGE_TIER_RANGES.map((tier) => (
          <li key={tier.minHours} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
            <span className="text-[var(--calico-slate-700)]">
              {t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours })}
            </span>
            <span className="flex items-baseline gap-2">
              {price && (
                <span className="font-semibold tabular-nums text-[var(--calico-ink)]">
                  {t('packageOffer.perHour', {
                    price: formatCurrency(packagePricing({ originalAmount: price, ...tier }).finalAmount),
                  })}
                </span>
              )}
              <span className="font-semibold text-[var(--calico-orange-text)]">
                {t('packageOffer.off', { percent: tier.discountPercent })}
              </span>
            </span>
          </li>
        ))}
      </ul>

      <Button asChild variant="outline" size="sm" className="h-auto w-full whitespace-normal py-2">
        <a href={buildWhatsAppLink(SUPPORT_CONFIG.contact.whatsappNumber, message)} target="_blank" rel="noopener noreferrer">
          <FaWhatsapp aria-hidden="true" />
          {t('packageOffer.cta')}
        </a>
      </Button>
    </section>
  );
}
