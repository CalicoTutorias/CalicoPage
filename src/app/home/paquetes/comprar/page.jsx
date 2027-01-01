"use client";

import React, { Suspense, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { BackButton } from '@/components/ui/back-button';
import { Button } from '@/components/ui/button';
import { PageHeader, PageTitle } from '@/components/ui/page-header';
import { useAuth } from '../../../context/SecureAuthContext';
import { useI18n } from '../../../../lib/i18n';
import { savePendingBooking } from '../../../services/utils/pendingBooking';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../../../components/SupportFAB/supportConfig';
import { PACKAGE_DAY, formatPackageHours } from '../../../components/PackageOffer/packageFormat';
import PackageHours from '../../../components/PackageOffer/PackageHours';
import PackageHowButton from '../../../components/PackageOffer/PackageHowButton';
import { useHourFormat } from '../../../components/AvailabilityCalendar/useHourFormat';
import { usePackageOptions } from './usePackageOptions';
import { usePackagePurchase } from './usePackagePurchase';
import {
  MINUTES_PER_HOUR, PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, isValidPackageHours,
} from '@/shared/payments/package-math';
import { prepaidExpiresAt, prepaidPurchase } from '@/shared/payments/prepaid-package';
import { commonPrice } from '@/shared/payments/tutor-price';
import { withReturnTo } from '@/shared/utils/returnTo';
import routes from '../../../../routes';
import CalicoCat from '@/app/components/BrandMotion/CalicoCat';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';

const CARD = 'rounded-2xl border border-[var(--calico-slate-200)] bg-white p-5 sm:p-6';
const FIELD_ERROR = 'mt-1 text-sm font-medium text-[var(--calico-danger)]';
const LABEL = 'block text-sm font-semibold text-[var(--calico-ink)]';
const courseOf = (o) => [o.courseName, o.courseDetail].filter(Boolean).join(' · ');
const optionKey = (o) => `${o.tutorId}:${o.courseId}`;

/** The first session of the link, chosen in the calendar; null without a valid one. */
function firstSession(start, end) {
  return start && end && Date.parse(start) < Date.parse(end) ? { start, end } : null;
}

function Loading() {
  const { t } = useI18n();
  return (
    <YarnLoader label={t('packages.buy.loading')} className="page-container min-h-[60vh] justify-center" />
  );
}

function Notice({ title, body, children }) {
  return (
    <div className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center`}>
      <PageTitle>{title}</PageTitle>
      <p className="text-sm text-[var(--calico-slate-500)]">{body}</p>
      {children}
    </div>
  );
}

/** Course (when the link does not say it), hours and price of the package, then the payment. */
function BuyForm({ options, initialHours, first }) {
  const router = useRouter();
  const { t, locale, formatCurrency, formatDate } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const formatHour = useHourFormat();
  const purchase = usePackagePurchase();
  const [chosen, setChosen] = useState(options.length === 1 ? optionKey(options[0]) : '');
  const [hours, setHours] = useState(initialHours);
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

  // Where to go after paying: to confirm the first session, or to choose it.
  const bookUrl = ({ tutorId, tutorName, courseId, courseName }) => (first
    ? routes.BOOK_SESSION({ tutorId, courseId, ...first, tutorName, course: courseName, location: 'Virtual' })
    : routes.TUTOR_DETAIL(tutorId, { courseId }));

  const submit = () => {
    if (optionMissing || termsMissing) {
      setTried(true);
      (optionMissing ? optionRef : termsRef).current?.focus();
      return;
    }
    if (!loggedIn) {
      const here = routes.PACKAGE_BUY({ ...option, ...first, hours });
      savePendingBooking(here);
      router.push(withReturnTo(routes.LOGIN, here));
      return;
    }
    purchase.pay({ tutorId: option.tutorId, courseId: option.courseId, hours, amount: money.amount, returnTo: bookUrl(option) });
  };

  if (purchase.phase === 'done') {
    const bought = purchase.package;
    return (
      <div role="status" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center`}>
        <CalicoCat scene="success" move="cheer" />
        <PageTitle>
          {t('packages.buy.doneTitle', { hours: bought.hours, course: bought.course.name })}
        </PageTitle>
        <p className="text-sm text-[var(--calico-slate-500)]">
          {t('packages.buy.doneBody', {
            tutor: bought.tutor.name,
            date: formatDate(new Date(Date.parse(bought.expiresAt) - 1), PACKAGE_DAY),
          })}
        </p>
        <Button asChild variant="primary" className="w-full">
          <Link href={bookUrl({ tutorId: bought.tutor.id, tutorName: bought.tutor.name, courseId: bought.course.id, courseName: bought.course.name })}>
            {t(`packages.buy.${first ? 'confirmFirst' : 'bookFirst'}`)}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <PageHeader title={t('packages.buy.title')} />
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className={`${CARD} flex flex-col gap-6`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              {options.length > 1 ? (
                <>
                  <label htmlFor="package-course" className={LABEL}>{t('packages.buy.course')}</label>
                  <select
                    id="package-course"
                    ref={optionRef}
                    value={chosen}
                    aria-invalid={tried && optionMissing}
                    aria-describedby={tried && optionMissing ? 'package-course-error' : undefined}
                    disabled={locked}
                    onChange={(e) => setChosen(e.target.value)}
                    className="mt-1 h-10 w-full rounded-md border border-[var(--calico-slate-300)] bg-white px-3 text-sm aria-invalid:border-[var(--calico-danger)]"
                  >
                    <option value="">{t('packages.buy.chooseCourse')}</option>
                    {options.map((o) => (
                      <option key={optionKey(o)} value={optionKey(o)}>
                        {t('packages.buy.option', { name: courseOf(o), price: formatCurrency(o.price) })}
                      </option>
                    ))}
                  </select>
                  {tried && optionMissing && (
                    <p id="package-course-error" role="alert" className={FIELD_ERROR}>{t('packages.buy.courseMissing')}</p>
                  )}
                </>
              ) : (
                <>
                  <p className={LABEL}>{t('packages.buy.course')}</p>
                  <p className="mt-1 text-[var(--calico-slate-700)] break-words">{courseOf(options[0])}</p>
                </>
              )}
            </div>
            <div>
              <p className={LABEL}>{t('packages.buy.tutor')}</p>
              <p className="mt-1 text-[var(--calico-slate-700)] break-words">{options[0].tutorName}</p>
            </div>
          </div>

          {first && (
            <div>
              <p className={LABEL}>{t('packages.buy.first')}</p>
              <p className="mt-1 text-[var(--calico-slate-700)] first-letter:uppercase">
                {formatDate(first.start, { weekday: 'long', day: 'numeric', month: 'long' })}, {formatHour({ start: new Date(first.start), end: new Date(first.end) })}
              </p>
              <p className="text-sm text-[var(--calico-slate-500)]">{t('packages.buy.firstHint')}</p>
            </div>
          )}

          <div role="group" aria-labelledby="package-hours">
            <p id="package-hours" className={`${LABEL} mb-2`}>{t('packages.buy.hours')}</p>
            <PackageHours hours={hours} onChange={setHours} disabled={locked} />
            {nextTier && pricePerHour && (
              <p className="mt-2 text-sm text-[var(--calico-slate-500)]">
                {t('packages.buy.nextTier', {
                  hours: nextTier.minHours,
                  price: formatCurrency(prepaidPurchase({ pricePerHour, hours: nextTier.minHours }).amount / nextTier.minHours),
                })}
              </p>
            )}
          </div>

          <div className="flex flex-col items-start gap-2 text-sm text-[var(--calico-slate-700)]">
            <p>{t('packages.rules.book')}</p>
            <p>{t('packages.rules.expiresOn', { date: formatDate(lastDay, PACKAGE_DAY) })}</p>
            <PackageHowButton lastDay={lastDay} />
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
              <Button asChild variant="primary">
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
                variant="primary"
                size="lg"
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
  const first = firstSession(searchParams.get('start'), searchParams.get('end'));
  const linkHours = Number(searchParams.get('hours'));
  const { status, options } = usePackageOptions({ tutorId, courseId });

  if (status === 'loading') return <Loading />;

  let body;
  if (options.length === 0) {
    body = (
      <Notice title={t('packages.buy.unavailableTitle')} body={t('packages.buy.unavailableBody')}>
        <Button asChild variant="primary"><Link href={routes.SEARCH_TUTORS}>{t('packages.highlight.choose')}</Link></Button>
      </Notice>
    );
  } else {
    body = <BuyForm options={options} initialHours={isValidPackageHours(linkHours) ? linkHours : PACKAGE_MIN_HOURS} first={first} />;
  }

  return (
    <main className="page-container py-6 lg:py-10 min-h-[calc(100vh-5rem)]">
      <BackButton
        href={courseId ? `${routes.SEARCH_TUTORS}?${new URLSearchParams({ courseId })}` : routes.SEARCH_TUTORS}
        label={t(courseId ? 'packages.buy.backLabel' : 'tutorProfile.error.back')}
        className="mb-4" />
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
