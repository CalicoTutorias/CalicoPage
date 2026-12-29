"use client";

import React, { useState } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import { PACKAGE_TIER_RANGES } from '@/shared/payments/package-math';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../SupportFAB/supportConfig';
import PackageRules from './PackageRules';

/**
 * "Cómo funcionan": opens the discounts and the rules of the hour packages in a
 * window, wherever they are offered. `lastDay`: the last day to use the hours, when known.
 */
export default function PackageHowButton({ lastDay = null, className }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" variant="link" aria-haspopup="dialog" className={className} onClick={() => setOpen(true)}>
        {t('packages.how.button')}
      </Button>
      {open && (
        <Dialog title={t('packages.how.title')} onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-[var(--space-3)] text-[length:var(--type-body-sm)]">
            <p>{t('packages.how.intro')}</p>
            <ul className="grid grid-cols-3 gap-2 text-center">
              {PACKAGE_TIER_RANGES.map((tier) => (
                <li key={tier.minHours} className="rounded-[var(--radius-md)] bg-[var(--role-soft)] px-2 py-[var(--space-2)]">
                  <span className="block font-bold text-[var(--role-text)]">{t('packages.highlight.tierOff', { percent: tier.discountPercent })}</span>
                  <span className="block text-[length:var(--type-caption)]">
                    {t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours })}
                  </span>
                </li>
              ))}
            </ul>
            <PackageRules lastDay={lastDay} />
            <Button asChild variant="secondary" className="self-start">
              <a
                href={buildWhatsAppLink(SUPPORT_CONFIG.contact.whatsappNumber, t('packages.how.message'))}
                target="_blank"
                rel="noopener noreferrer"
              >
                <FaWhatsapp aria-hidden="true" />
                {t('packages.how.whatsapp')}
              </a>
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
