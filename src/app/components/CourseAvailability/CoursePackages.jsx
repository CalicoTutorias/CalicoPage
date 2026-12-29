'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import PackageHours from '@/app/components/PackageOffer/PackageHours';
import PackageHowButton from '@/app/components/PackageOffer/PackageHowButton';
import { PACKAGE_DAY } from '@/app/components/PackageOffer/packageFormat';
import { PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, tierForHours } from '@/shared/payments/package-math';
import { prepaidExpiresAt, prepaidPurchase } from '@/shared/payments/prepaid-package';
import routes from '@/routes';
import TutorLink from './TutorLink';

/** Tutors shown before "ver más": the calendar stays close below. */
const MAX_LISTED = 4;

/**
 * How many hours the student needs, above the calendar of a course. From
 * PACKAGE_MIN_HOURS on the package of those hours applies by itself: only the
 * tutors who can sell it are listed (they accept packages, have a price and
 * published hours), each with the total already discounted. With fewer hours
 * the calendar is the way. Without any such tutor there is nothing to choose.
 *
 * @param {{ tutors: Array, slots: Array, courseId: string, hours: number, onHours: (hours: number) => void }} props
 */
export default function CoursePackages({ tutors, slots, courseId, hours, onHours }) {
  const { t, formatCurrency, formatDate } = useI18n();
  const titleId = useId();
  const [all, setAll] = useState(false);
  const [lastDay] = useState(() => new Date(prepaidExpiresAt(new Date()).getTime() - 1));

  const withHours = new Set(slots.flatMap((slot) => slot.options.map(({ tutorId }) => tutorId)));
  const sellers = tutors.filter((tutor) => tutor.acceptsPackages && tutor.pricePerHour > 0 && withHours.has(tutor.id));
  if (sellers.length === 0) return null;

  const { discountPercent, minHours } = tierForHours(hours);
  const range = PACKAGE_TIER_RANGES.find((tier) => tier.minHours === minHours);
  const shown = all ? sellers : sellers.slice(0, MAX_LISTED);

  return (
    <section
      aria-labelledby={titleId}
      data-testid="course-packages"
      className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]"
    >
      <div className="mb-[var(--space-2)] flex flex-wrap items-center justify-between gap-x-4">
        <h2 id={titleId} className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{t('packages.picker.title')}</h2>
        <PackageHowButton lastDay={lastDay} />
      </div>
      <PackageHours hours={hours} onChange={onHours} />

      {!range ? (
        <p className="mt-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
          {t('packages.picker.single', { hours: PACKAGE_MIN_HOURS })}
        </p>
      ) : (
        <>
          <div role="status" className="mt-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--role-soft)] px-[var(--space-3)] py-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
            <p className="font-semibold">
              {t('packages.picker.applied', {
                range: t(`packageHours.${range.maxHours ? 'between' : 'from'}`, { min: range.minHours, max: range.maxHours }),
                percent: discountPercent,
              })}
            </p>
            <p>{t('packages.picker.description', { hours, date: formatDate(lastDay, PACKAGE_DAY) })}</p>
          </div>

          <h3 className="mt-[var(--space-3)] text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]">
            {t(`packages.picker.${sellers.length === 1 ? 'tutorsOne' : 'tutorsMany'}`, { count: sellers.length })}
          </h3>
          <ul className="mt-1 divide-y divide-[var(--calico-slate-200)]">
            {shown.map((tutor) => {
              const money = prepaidPurchase({ pricePerHour: tutor.pricePerHour, hours });
              return (
                <li key={tutor.id} className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 py-[var(--space-2)]">
                  <div className="flex min-w-0 flex-1 basis-48">
                    <TutorLink tutor={tutor} courseId={courseId} />
                  </div>
                  <p className="flex flex-col items-end text-[length:var(--type-caption)] tabular-nums text-[var(--calico-body-muted)]">
                    <span className="text-[length:var(--type-body-sm)]">
                      <span className="sr-only">{t('packages.picker.before')} </span>
                      <s>{formatCurrency(money.originalAmount)}</s>
                      {' '}
                      <span className="font-bold text-[var(--calico-ink)]">
                        {t('packages.picker.total', { price: formatCurrency(money.amount), hours })}
                      </span>
                    </span>
                    <span>{t('packages.picker.perHour', { price: formatCurrency(money.amount / hours) })}</span>
                  </p>
                  <Button asChild variant="soft" size="sm">
                    <Link
                      href={routes.PACKAGE_BUY({ tutorId: tutor.id, courseId, hours })}
                      aria-label={t('packages.picker.chooseTutor', { hours, tutor: tutor.name })}
                    >
                      {t('packages.picker.choose')}
                    </Link>
                  </Button>
                </li>
              );
            })}
          </ul>
          {shown.length < sellers.length && (
            <Button type="button" variant="text" size="sm" onClick={() => setAll(true)}>
              {t('courseAvailability.allTutors', { count: sellers.length })}
            </Button>
          )}
          <p className="mt-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
            {t('packages.picker.calendar')}
          </p>
        </>
      )}
    </section>
  );
}
