"use client";

import React from 'react';
import { useI18n } from '../../../lib/i18n';
import { PACKAGE_DAY } from '../../components/PackageOffer/packageFormat';

/** What the student agrees to when buying. `lastDay`: the last day to use the hours, when known. */
export default function PackageRules({ lastDay = null }) {
  const { t, formatDate } = useI18n();
  const rules = [
    t('packages.rules.book'),
    lastDay ? t('packages.rules.expiresOn', { date: formatDate(lastDay, PACKAGE_DAY) }) : t('packages.rules.expires'),
    t('packages.rules.cancel'),
    t('packages.rules.refund'),
    t('packages.rules.tutor'),
  ];
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm text-[var(--calico-slate-700)]">
      {rules.map((rule) => <li key={rule}>{rule}</li>)}
    </ul>
  );
}
