"use client";

import React, { Suspense, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, ChevronLeft, Loader2, Minus, Plus } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { Button } from '@/components/ui/button';
import { useAuth } from '../../../context/SecureAuthContext';
import { useI18n } from '../../../../lib/i18n';
import { savePendingBooking } from '../../../services/utils/pendingBooking';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../../../components/SupportFAB/supportConfig';
import { PACKAGE_DAY, formatPackageHours } from '../../../components/PackageOffer/packageFormat';
import PackageRules from '../PackageRules';
import { usePackageOptions } from './usePackageOptions';
import { usePackagePurchase } from './usePackagePurchase';
import {
  MINUTES_PER_HOUR, PACKAGE_MAX_HOURS, PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES,
} from '@/shared/payments/package-math';
import { prepaidExpiresAt, prepaidPurchase } from '@/shared/payments/prepaid-package';
import { commonPrice } from '@/shared/payments/tutor-price';
import { withReturnTo } from '@/shared/utils/returnTo';
import routes from '../../../../routes';

const CARD = 'rounded-2xl border border-[var(--calico-slate-200)] bg-white p-5 sm:p-6';
const FIELD_ERROR = 'mt-1 text-sm font-medium text-[var(--calico-danger)]';
const LABEL = 'block text-sm font-semibold text-[var(--calico-ink)]';
const optionKey = (o) => `${o.tutorId}:${o.courseId}`;

function Loading() {
  const { t } = useI18n();
  return (
    <p role="status" className="page-container flex min-h-[60vh] items-center justify-center gap-2 text-[var(--calico-slate-500)]">
      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
      {t('packages.buy.loading')}
    </p>
  );
}

function Notice({ title, body, children }) {
  return (
    <div className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center`}>
      <h1 className="text-xl font-bold text-[var(--calico-ink)]">{title}</h1>
      <p className="text-sm text-[var(--calico-slate-500)]">{body}</p>
      {children}
    </div>
  );
}

/** Tutor, course, hours and price of the package, then the payment. */
function BuyForm({ options, asksFor }) {
  const router = useRouter();
  const { t, locale, formatCurrency, formatDate } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const purchase = usePackagePurchase();
  const [chosen, setChosen] = useState(options.length === 1 ? optionKey(options[0]) : '');
  const [hours, setHours] = useState(PACKAGE_MIN_HOURS);
  const [accepted, setAccepted] = useState(false);
  // After the first try, what is missing is said next to each field.
  const [tried, setTried] = useState(false);
  const optionRef = useRef(null);
  const termsRef = useRef(null);
  const [now] = useState(() => new Date());

  const option = options.find((o) => optionKey(o) === chosen) ?? null;
  // Before choosing, a price only if every option costs the same.
  const pricePerHour = option?.price ?? commonPrice(options.map((o) => o.price));
  const money = pricePerHour ? prepaidPurchase({ pricePerHour, hours }) : null;
  const nextTier = PACKAGE_TIER_RANGES.find((tier) => tier.minHours > hours);
  const lastDay = new Date(prepaidExpiresAt(now).getTime() - 1);
  const locked = purchase.phase !== 'idle';
  const loggedIn = Boolean(user?.isLoggedIn);
  const optionMissing = !option;
  const termsMissing = loggedIn && !accepted;

  const submit = () => {
    if (optionMissing || termsMissing) {
      setTried(true);
      (optionMissing ? optionRef : termsRef).current?.focus();
      return;
    }
    if (!loggedIn) {
      const here = routes.PACKAGE_BUY(option);
      savePendingBooking(here);
      router.push(withReturnTo(routes.LOGIN, here));
      return;
    }
    purchase.pay({ tutorId: option.tutorId, courseId: option.courseId, hours, amount: money.amount });
  };

  if (purchase.phase === 'done') {
    const bought = purchase.package;
    return (
      <div role="status" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center`}>
        <CheckCircle2 className="size-12 text-[var(--calico-green-success)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--calico-ink)]">
          {t('packages.buy.doneTitle', { hours: bought.hours, course: bought.course.name })}
        </h1>
        <p className="text-sm text-[var(--calico-slate-500)]">
          {t('packages.buy.doneBody', {
            tutor: bought.tutor.name,
            date: formatDate(new Date(Date.parse(bought.expiresAt) - 1), PACKAGE_DAY),
          })}
        </p>
        <Button asChild variant="cta" size="lg" className="w-full">
          <Link href={routes.TUTOR_DETAIL(bought.tutor.id, { courseId: bought.course.id })}>{t('packages.buy.bookFirst')}</Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link href={routes.PACKAGES}>{t('packages.buy.seeMine')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-bold text-[var(--calico-ink)] sm:text-3xl">{t('packages.buy.title')}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className={`${CARD} flex flex-col gap-6`}>
          <div className="grid gap-4 sm:grid-cols-2">
            {['course', 'tutor'].map((field) => {
              const nameOf = (o) => (field === 'course' ? o.courseName : o.tutorName);
              const id = `package-${field}`;
              return (
                <div key={field}>
                  {asksFor === field && options.length > 1 ? (
                    <>
                      <label htmlFor={id} className={LABEL}>{t(`packages.buy.${field}`)}</label>
                      <select
                        id={id}
                        ref={optionRef}
                        value={chosen}
                        aria-invalid={tried && optionMissing}
                        aria-describedby={tried && optionMissing ? `${id}-error` : undefined}
                        disabled={locked}
                        onChange={(e) => setChosen(e.target.value)}
                        className="mt-1 h-10 w-full rounded-md border border-[var(--calico-slate-300)] bg-white px-3 text-sm aria-invalid:border-[var(--calico-danger)]"
                      >
                        <option value="">{t(`packages.buy.${field === 'course' ? 'chooseCourse' : 'chooseTutor'}`)}</option>
                        {options.map((o) => (
                          <option key={optionKey(o)} value={optionKey(o)}>
                            {t('packages.buy.option', { name: nameOf(o), price: formatCurrency(o.price) })}
                          </option>
                        ))}
                      </select>
                      {tried && optionMissing && (
                        <p id={`${id}-error`} role="alert" className={FIELD_ERROR}>{t(`packages.buy.${field}Missing`)}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className={LABEL}>{t(`packages.buy.${field}`)}</p>
                      <p className="mt-1 text-[var(--calico-slate-700)] break-words">{nameOf(options[0])}</p>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div role="group" aria-labelledby="package-hours">
            <p id="package-hours" className={LABEL}>{t('packages.buy.hours')}</p>
            <div className="mt-2 flex items-center gap-3">
              <Button type="button" variant="outline" size="icon-lg" aria-label={t('packages.buy.less')} disabled={locked || hours <= PACKAGE_MIN_HOURS} onClick={() => setHours(hours - 1)}>
                <Minus aria-hidden="true" />
              </Button>
              <span aria-live="polite" className="min-w-16 text-center text-2xl font-bold tabular-nums text-[var(--calico-ink)]">
                {t('packages.buy.hoursValue', { hours })}
              </span>
              <Button type="button" variant="outline" size="icon-lg" aria-label={t('packages.buy.more')} disabled={locked || hours >= PACKAGE_MAX_HOURS} onClick={() => setHours(hours + 1)}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {PACKAGE_TIER_RANGES.map((tier) => {
                const active = hours >= tier.minHours && (!tier.maxHours || hours <= tier.maxHours);
                return (
                  <Button key={tier.minHours} type="button" size="sm" variant={active ? 'cta' : 'outline'} aria-pressed={active} disabled={locked} onClick={() => setHours(tier.minHours)}>
                    {t(`packageHours.${tier.maxHours ? 'between' : 'from'}`, { min: tier.minHours, max: tier.maxHours })}
                    {' · '}
                    {t('packages.highlight.tierOff', { percent: tier.discountPercent })}
                  </Button>
                );
              })}
            </div>
            {nextTier && pricePerHour && (
              <p className="mt-2 text-sm text-[var(--calico-slate-500)]">
                {t('packages.buy.nextTier', {
                  hours: nextTier.minHours,
                  price: formatCurrency(prepaidPurchase({ pricePerHour, hours: nextTier.minHours }).amount / nextTier.minHours),
                })}
              </p>
            )}
          </div>

          <div>
            <h2 className={`${LABEL} mb-2`}>{t('packages.page.rulesTitle')}</h2>
            <PackageRules lastDay={lastDay} />
          </div>
        </div>

        <div className={`${CARD} flex flex-col gap-4 lg:sticky lg:top-24`}>
          {money && (
            <dl className="flex flex-col gap-2 text-sm" data-testid="package-total">
              <div className="flex justify-between gap-3">
                <dt className="text-[var(--calico-slate-500)]">
                  {t('packages.buy.list', { hours: formatPackageHours(money.committedMinutes, locale), price: formatCurrency(pricePerHour) })}
                </dt>
                <dd className="tabular-nums">{formatCurrency(money.originalAmount)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-[var(--calico-green-success)]">
                <dt>{t('packages.buy.discount', { percent: money.discountPercent })}</dt>
                <dd className="font-semibold tabular-nums">−{formatCurrency(money.discountAmount)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-[var(--calico-slate-100)] pt-2">
                <dt className="font-semibold text-[var(--calico-ink)]">{t('packages.buy.total')}</dt>
                <dd className="text-2xl font-bold tabular-nums text-[var(--calico-ink)]">{formatCurrency(money.amount)}</dd>
              </div>
              <div className="flex justify-end text-[var(--calico-slate-500)]">
                <dd>{t('packages.buy.perHour', { price: formatCurrency((money.amount * MINUTES_PER_HOUR) / money.committedMinutes) })}</dd>
              </div>
            </dl>
          )}

          <div>
            <label className="flex items-start gap-2 text-sm text-[var(--calico-slate-700)]">
              <input
                ref={termsRef}
                type="checkbox"
                className="mt-1"
                checked={accepted}
                disabled={locked}
                aria-invalid={tried && termsMissing}
                aria-describedby={tried && termsMissing ? 'package-terms-error' : undefined}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>
                {t('packages.buy.terms')}{' '}
                <Link href={`${routes.TERMS_AND_CONDITIONS}#${routes.TERMS_PACKAGES_ANCHOR}`} target="_blank" className="underline underline-offset-2">{t('packages.buy.termsLink')}</Link>
              </span>
            </label>
            {tried && termsMissing && (
              <p id="package-terms-error" role="alert" className={FIELD_ERROR}>{t('packages.buy.termsMissing')}</p>
            )}
          </div>

          {purchase.errorKey && (
            <p role="alert" className="rounded-lg bg-[var(--calico-danger-soft)] p-3 text-sm text-[var(--calico-danger)]">{t(purchase.errorKey)}</p>
          )}
          {purchase.phase === 'confirming' && (
            <p role="status" className="rounded-lg bg-[var(--calico-info-soft)] p-3 text-sm text-[var(--calico-info-text)]">{t('packages.buy.confirming')}</p>
          )}
          {purchase.phase === 'stuck' ? (
            <div role="status" data-testid="package-stuck" className="flex flex-col gap-3 rounded-lg bg-[var(--calico-warning-soft)] p-4 text-sm text-[var(--calico-warning-text)]">
              <p className="font-semibold">{t(`packages.buy.${purchase.pending ? 'pendingTitle' : 'stuckTitle'}`)}</p>
              <p>{t(`packages.buy.${purchase.pending ? 'pendingBody' : 'stuckBody'}`)}</p>
              <p className="break-all text-xs">{t('booking.payment.reference', { reference: purchase.reference })}</p>
              <Button asChild variant="success">
                <a
                  href={buildWhatsAppLink(SUPPORT_CONFIG.contact.whatsappNumber, t('packages.buy.whatsapp', { reference: purchase.reference }))}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <FaWhatsapp aria-hidden="true" />
                  {t('booking.payment.whatsappCta', { number: SUPPORT_CONFIG.contact.whatsappLabel })}
                </a>
              </Button>
            </div>
          ) : (
            <>
              <Button
                type="button"
                variant="cta"
                size="xl"
                className="h-auto min-h-12 w-full whitespace-normal"
                disabled={locked || authLoading}
                onClick={submit}
              >
                {locked && <Loader2 className="animate-spin" aria-hidden="true" />}
                {locked && t('packages.buy.processing')}
                {!locked && !loggedIn && t('packages.buy.login')}
                {!locked && loggedIn && (money ? t('packages.buy.pay', { amount: formatCurrency(money.amount) }) : t('packages.buy.title'))}
              </Button>
              <p className="text-center text-xs text-[var(--calico-slate-500)]">{t('packages.buy.methods')}</p>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function BuyPackage() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const tutorId = searchParams.get('tutorId');
  const courseId = searchParams.get('courseId');
  const { status, options } = usePackageOptions({ tutorId, courseId });

  if (status === 'loading') return <Loading />;

  let body;
  if (options.length === 0) {
    body = (
      <Notice title={t('packages.buy.unavailableTitle')} body={t('packages.buy.unavailableBody')}>
        <Button asChild variant="cta"><Link href={routes.SEARCH_TUTORS}>{t('packages.highlight.choose')}</Link></Button>
      </Notice>
    );
  } else {
    body = <BuyForm options={options} asksFor={tutorId ? 'course' : 'tutor'} />;
  }

  return (
    <main className="page-container py-6 lg:py-10 min-h-[calc(100vh-5rem)]">
      <Link href={routes.PACKAGES} className="mb-4 inline-flex items-center gap-1 text-sm text-[var(--calico-slate-500)] hover:text-[var(--calico-ink)]">
        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        {t('packages.buy.back')}
      </Link>
      {body}
    </main>
  );
}

export default function BuyPackagePage() {
  return (
    <Suspense fallback={<Loading />}>
      <BuyPackage />
    </Suspense>
  );
}
