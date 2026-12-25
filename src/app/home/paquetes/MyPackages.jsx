"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { PackageService } from '../../services/core/PackageService';
import { PACKAGE_DAY, formatPackageHours } from '../../components/PackageOffer/packageFormat';
import PackageRefundForm from './PackageRefundForm';
import routes from '../../../routes';
import CalicoCat from '@/app/components/BrandMotion/CalicoCat';

const statusOf = (pkg) => {
  if (pkg.closeReason === 'Expired' || (pkg.status === 'ACTIVE' && pkg.expired)) return 'expired';
  if (pkg.status !== 'ACTIVE') return 'closed';
  return pkg.remainingMinutes === 0 ? 'used' : null;
};

function PackageCard({ pkg, onChanged }) {
  const { t, locale, formatCurrency, formatDate } = useI18n();
  const [refunding, setRefunding] = useState(false);
  const status = statusOf(pkg);
  const total = pkg.hours * 60;
  const left = status === 'closed' || status === 'expired' ? 0 : pkg.remainingMinutes;
  // Calico closed it: the student still has to say where to send the money.
  const owesMethod = pkg.refund?.status === 'Pending' && !pkg.refund.method;

  return (
    <li className="rounded-2xl border border-[var(--calico-slate-200)] bg-white p-5 flex flex-col gap-3" data-testid="my-package">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold text-[var(--calico-ink)] break-words">{pkg.course.name}</h3>
          <p className="text-sm text-[var(--calico-slate-500)]">{t('packages.mine.with', { tutor: pkg.tutor.name })}</p>
        </div>
        {status && (
          <span className="rounded-full bg-[var(--calico-slate-100)] px-3 py-1 text-xs font-semibold text-[var(--calico-slate-700)]">
            {t(`packages.mine.status.${status}`)}
          </span>
        )}
      </div>

      {!status && (
        <>
          <div>
            <p className="text-sm font-semibold text-[var(--calico-ink)]">
              {t('packages.mine.left', { left: formatPackageHours(left, locale), total: formatPackageHours(total, locale) })}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--calico-slate-100)]" aria-hidden="true">
              <div className="h-full rounded-full bg-[var(--calico-orange)]" style={{ width: `${(left / total) * 100}%` }} />
            </div>
            <p className="mt-2 text-sm text-[var(--calico-slate-500)]">
              {t('packages.mine.until', { date: formatDate(pkg.lastDay, PACKAGE_DAY) })}
            </p>
          </div>
          {!refunding && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="cta">
                <Link href={routes.TUTOR_DETAIL(pkg.tutor.id, { courseId: pkg.course.id })}>{t('packages.mine.book')}</Link>
              </Button>
              {pkg.refundable > 0 && (
                <Button type="button" variant="ghost" onClick={() => setRefunding(true)}>{t('packages.mine.giveBack')}</Button>
              )}
            </div>
          )}
        </>
      )}

      {pkg.refund && !owesMethod && (
        <p className="text-sm text-[var(--calico-slate-700)]">
          {t(`packages.mine.${pkg.refund.status === 'Pending' ? 'refundPending' : 'refundDone'}`, { amount: formatCurrency(pkg.refund.amount) })}
        </p>
      )}

      {(refunding || owesMethod) && (
        <PackageRefundForm
          pkg={pkg}
          onlyMethod={owesMethod}
          onCancel={() => setRefunding(false)}
          onDone={() => { setRefunding(false); onChanged(); }}
        />
      )}
    </li>
  );
}

/** The student's prepaid packages: hours left, until when, and what they can do with them. */
export default function MyPackages() {
  const { t } = useI18n();
  const [state, setState] = useState({ status: 'loading', packages: [] });

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    let active = true;
    PackageService.listMine().then((res) => {
      if (!active) return;
      const now = Date.now();
      setState(res.success
        ? { status: 'ready', packages: res.packages.map((p) => ({ ...p, expired: Date.parse(p.expiresAt) <= now })) }
        : { status: 'error', packages: [] });
    });
    return () => { active = false; };
  }, [reloadKey]);

  return (
    <section aria-labelledby="my-packages-title">
      <h2 id="my-packages-title" className="mb-3 text-xl font-bold text-[var(--calico-ink)]">{t('packages.mine.title')}</h2>
      {state.status === 'loading' && (
        <p role="status" className="flex items-center gap-2 text-sm text-[var(--calico-slate-500)]">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          {t('packages.mine.loading')}
        </p>
      )}
      {state.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[var(--calico-slate-700)]">
          {t('packages.mine.error')}
          <Button type="button" variant="outline" size="sm" onClick={reload}>{t('packages.mine.retry')}</Button>
        </div>
      )}
      {state.status === 'ready' && state.packages.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CalicoCat pose="leyendo" />
          <p className="text-sm text-[var(--calico-slate-500)]">{t('packages.mine.empty')}</p>
        </div>
      )}
      {state.packages.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.packages.map((pkg) => <PackageCard key={pkg.id} pkg={pkg} onChanged={reload} />)}
        </ul>
      )}
    </section>
  );
}
