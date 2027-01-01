'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterTabs } from '@/components/ui/filters';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import NotifyMeButton from '@/app/components/NotifyMeButton/NotifyMeButton';
import { readCourseChoice, saveCourseChoice } from '@/app/services/utils/courseAvailabilityChoice';
import { DEFAULT_SESSION_MINUTES } from '@/shared/sessions/session-duration';
import { packagePricing, tierForHours } from '@/shared/payments/package-math';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import BookingCalendar from '@/app/components/AvailabilityCalendar/BookingCalendar';
import { HOUR_ORDERS, orderHours, packagesOf, sessionPrice, universityFirst } from '@/app/components/AvailabilityCalendar/bookingHours';
import PackagePrice from '@/app/components/AvailabilityCalendar/PackagePrice';
import { useBookSession } from '@/app/components/AvailabilityCalendar/useBookSession';
import { useHourFormat } from '@/app/components/AvailabilityCalendar/useHourFormat';
import CourseTutors from './CourseTutors';
import HourTutors from './HourTutors';

/**
 * Booking a course: when, how much and with whom, in that order. The student
 * picks a day of the month and sees its hours, each with the tutors who can
 * teach at it and the total price; "Agendar" opens the booking summary. The
 * hours come from the server with the booking rules already applied (GET
 * /api/courses/[id]/availability): everything here only groups and orders them.
 *
 * Several hours are a package: only the tutors who sell them stay, with the
 * total already discounted, and "Agendar" opens the purchase.
 *
 * Tutors of the student's university go first, unless `ownUniversityFirst` is false.
 *
 * Mount it with `key={courseId}`: a new course starts from a clean state.
 */
export default function CourseAvailability({ courseId, courseName = '', ownUniversityFirst = true }) {
  const { t, formatCurrency } = useI18n();
  const { book, buyPackage, authModal } = useBookSession();
  const formatHour = useHourFormat();

  const [status, setStatus] = useState('loading'); // loading | error | ready
  const [data, setData] = useState({ tutors: [], slots: [] });
  const [reloadKey, setReloadKey] = useState(0);
  // What they had chosen before opening a tutor's profile, if they come back.
  const [choice, setChoice] = useState(() => ({
    day: null, minutes: DEFAULT_SESSION_MINUTES, order: HOUR_ORDERS[0], hours: null, ...readCourseChoice(courseId),
  }));
  const order = HOUR_ORDERS.includes(choice.order) ? choice.order : HOUR_ORDERS[0];

  const choose = (change) => {
    const next = { ...choice, ...change };
    setChoice(next);
    saveCourseChoice(courseId, next);
  };

  useEffect(() => {
    let active = true;
    AvailabilityService.getCourseAvailability(courseId).then((res) => {
      if (!active) return;
      if (res.success) setData({ tutors: res.tutors, slots: res.slots });
      setStatus(res.success ? 'ready' : 'error');
    });
    return () => { active = false; };
  }, [courseId, reloadKey]);

  const retry = () => {
    setStatus('loading');
    setReloadKey((key) => key + 1);
  };

  const { slots } = data;
  const packages = useMemo(() => packagesOf(
    slots,
    data.tutors.filter((tutor) => tutor.acceptsPackages && tutor.pricePerHour > 0).map(({ id }) => id),
    choice.hours,
  ), [slots, data.tutors, choice.hours]);
  const packageHours = packages?.hours;
  const tutors = useMemo(() => {
    const listed = ownUniversityFirst ? data.tutors : data.tutors.map((tutor) => ({ ...tutor, sameUniversity: false }));
    if (!packageHours) return listed;
    const sellers = new Set(packages.slots.flatMap(({ options }) => options.map(({ tutorId }) => tutorId)));
    return listed.filter(({ id }) => sellers.has(id));
  }, [data.tutors, ownUniversityFirst, packages, packageHours]);
  // What an hour ends up costing, wherever a price per hour is shown.
  const tutorsByHour = packageHours
    ? tutors.map((tutor) => ({ ...tutor, pricePerHour: packagePricing({ originalAmount: tutor.pricePerHour, ...tierForHours(packageHours) }).finalAmount }))
    : tutors;
  const orderOptions = useMemo(
    () => HOUR_ORDERS.map((value) => ({ value, label: t(`courseAvailability.orders.${value}`) })),
    [t],
  );

  return (
    <section
      aria-label={t('courseAvailability.title')}
      className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]"
      data-testid="course-availability"
    >
      <h2 className="sr-only">{t('courseAvailability.title')}</h2>

      {status === 'loading' && <YarnLoader label={t('courseAvailability.loading')} className="py-[var(--space-6)]" />}

      {status === 'error' && (
        <Notice
          kind="error"
          action={<Button type="button" variant="secondary" onClick={retry}>{t('courseAvailability.retry')}</Button>}
        >
          {t('courseAvailability.error')}
        </Notice>
      )}

      {status === 'ready' && slots.length === 0 && (
        <>
          <EmptyState
            scene="noResults"
            as="h3"
            title={t('courseAvailability.emptyTitle')}
            text={t('courseAvailability.emptyHint')}
            action={<NotifyMeButton courseId={courseId} source="course_detail" />}
          />
          {tutors.length > 0 && <CourseTutors tutors={universityFirst(tutors)} courseId={courseId} title={t('courseAvailability.tutorsTitle')} />}
        </>
      )}

      {status === 'ready' && slots.length > 0 && (
        <BookingCalendar
          slots={slots}
          packages={packages}
          choice={choice}
          onChoose={choose}
          below={<CourseTutors tutors={universityFirst(tutorsByHour)} courseId={courseId} title={t('courseAvailability.byTutor')} />}
        >
          {(hours, minutes) => (
            <>
              {!packageHours && (
                <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
                  {t('courseAvailability.totalFor', { duration: t(`availability.calendar.duration.options.${minutes}`) })}
                </p>
              )}
              {tutors.length > 1 && (
                <div className="mt-[var(--space-2)] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]" aria-hidden="true">
                    {t('courseAvailability.orderLabel')}
                  </span>
                  <FilterTabs
                    label={t('courseAvailability.orderLabel')}
                    value={order}
                    onChange={(value) => choose({ order: value })}
                    options={orderOptions}
                  />
                </div>
              )}
              <ul aria-label={t('courseAvailability.hoursLabel')} className="mt-[var(--space-3)]">
                {orderHours(hours, tutors, order).map((hour) => (
                  <HourTutors
                    key={hour.start.toISOString()}
                    label={formatHour(hour)}
                    tutors={hour.tutors}
                    courseId={courseId}
                    priceOf={(tutor) => {
                      if (packageHours) return <PackagePrice pricePerHour={tutor.pricePerHour} hours={packageHours} />;
                      const price = sessionPrice(tutor.pricePerHour, minutes);
                      return price && formatCurrency(price);
                    }}
                    onBook={(tutor) => {
                      const session = { tutorId: tutor.id, courseId, start: hour.start, end: hour.end };
                      if (packageHours) buyPackage({ ...session, hours: packageHours });
                      else book({ ...session, tutorName: tutor.name, course: courseName });
                    }}
                  />
                ))}
              </ul>
            </>
          )}
        </BookingCalendar>
      )}

      {authModal}
    </section>
  );
}
