"use client";

import React from 'react';
import { useAuth } from '../../context/SecureAuthContext';
import { useI18n } from '../../../lib/i18n';
import PackageHighlight from '../../components/PackageOffer/PackageHighlight';
import { isPurchaseOpen } from '@/shared/payments/prepaid-package';
import MyPackages from './MyPackages';
import PackageRules from './PackageRules';

/** Hour packages: the student's own, the discounts and the rules. Open without an account. */
export default function PackagesPage() {
  const { t } = useI18n();
  const { user } = useAuth();

  return (
    <main className="page-container py-6 lg:py-10 min-h-[calc(100vh-5rem)] flex flex-col gap-8">
      <header>
        <h1 className="text-2xl font-bold text-[var(--calico-ink)] sm:text-3xl">{t('packages.page.title')}</h1>
        <p className="mt-2 max-w-2xl text-[var(--calico-slate-500)]">{t(isPurchaseOpen() ? 'packages.page.intro' : 'packageOffer.subtitle')}</p>
      </header>
      {user?.isLoggedIn && <MyPackages />}
      <PackageHighlight showRules={false} />
      {isPurchaseOpen() && (
        <section aria-labelledby="package-rules-title" className="max-w-2xl">
          <h2 id="package-rules-title" className="mb-3 text-xl font-bold text-[var(--calico-ink)]">{t('packages.page.rulesTitle')}</h2>
          <PackageRules />
        </section>
      )}
    </main>
  );
}
