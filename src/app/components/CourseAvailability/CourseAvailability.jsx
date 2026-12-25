'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { useAuth } from '@/app/context/SecureAuthContext';
import AuthModal from '@/app/components/AuthModal/AuthModal';
import PackageOffer from '@/app/components/PackageOffer/PackageOffer';
import NotifyMeButton from '@/app/components/NotifyMeButton/NotifyMeButton';
import { savePendingBooking, clearPendingBooking } from '@/app/services/utils/pendingBooking';
import { readCourseChoice, saveCourseChoice } from '@/app/services/utils/courseAvailabilityChoice';
import { PACKAGE_TIER_RANGES } from '@/shared/payments/package-math';
import { commonPrice } from '@/shared/payments/tutor-price';
import { computeSessionAmount } from '@/shared/payments/session-amount';
import { DEFAULT_SESSION_MINUTES } from '@/shared/sessions/session-duration';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import TutorHoursCard from './TutorHoursCard';

const MS_PER_MINUTE = 60_000;
const MAX_PACKAGE_DISCOUNT = Math.max(...PACKAGE_TIER_RANGES.map((tier) => tier.discountPercent));

/** Times of day a student can narrow to, by the local hour a session starts. */
const PERIODS = {
  all: () => true,
  morning: (hour) => hour < 12,
  afternoon: (hour) => hour >= 12 && hour < 18,
  evening: (hour) => hour >= 18,
};

/** Local calendar day of an instant, as YYYY-MM-DD (the student's time zone). */
function localDayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * A course's joint availability (plan F8.6): pick a day and see one card per
 * tutor with who they are, their price and their free hours. Tapping an hour
 * books it with that tutor. It is grouped by tutor, not by hour, so the student
 * can compare them without reading the same names once per hour (Felipe,
 * 2026-12-25); whoever is in a hurry narrows the day to a time of day. The hours
 * come from the server with the booking rules already applied
 * (GET /api/courses/[id]/availability). `onTutorsLoaded` hands the tutors, each
 * with their own price, to the page.
 *
 * Mount it with `key={courseId}`: a new course starts from a clean state.
 */
export default function CourseAvailability({ courseId, courseName = '', onTutorsLoaded }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { t, locale, formatCurrency } = useI18n();
  const uid = useId();

  const [status, setStatus] = useState('loading'); // loading | error | ready
  const [data, setData] = useState({ tutors: [], slots: [] });
  const [reloadKey, setReloadKey] = useState(0);
  // What they had chosen before opening a tutor's profile, if they come back.
  const [choice, setChoice] = useState(() => ({
    day: null, minutes: DEFAULT_SESSION_MINUTES, period: 'all', ...readCourseChoice(courseId),
  }));
  const [showPackages, setShowPackages] = useState(false);
  // Booking URL held while an anonymous visitor signs in; truthy = modal open.
  const [pendingAuthUrl, setPendingAuthUrl] = useState(null);

  const choose = (change) => {
    const next = { ...choice, ...change };
    setChoice(next);
    saveCourseChoice(courseId, next);
  };

  useEffect(() => {
    let active = true;
    AvailabilityService.getCourseAvailability(courseId).then((res) => {
      if (!active) return;
      if (!res.success) {
        setStatus('error');
        return;
      }
      setData({ tutors: res.tutors, slots: res.slots });
      setStatus('ready');
      onTutorsLoaded?.(res.tutors);
    });
    return () => { active = false; };
  }, [courseId, reloadKey, onTutorsLoaded]);

  const retry = () => {
    setStatus('loading');
    setReloadKey((key) => key + 1);
  };

  const localeTag = locale === 'en' ? 'en-US' : 'es-CO';
  const formats = useMemo(() => ({
    time: new Intl.DateTimeFormat(localeTag, locale === 'en'
      ? { hour: 'numeric', minute: '2-digit' }
      : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    weekday: new Intl.DateTimeFormat(localeTag, { weekday: 'short' }),
    dayMonth: new Intl.DateTimeFormat(localeTag, { day: 'numeric', month: 'short' }),
    longDay: new Intl.DateTimeFormat(localeTag, { weekday: 'long', day: 'numeric', month: 'long' }),
  }), [locale, localeTag]);

  // Lengths someone offers; the chosen one falls back to the shortest offered.
  const durationOptions = useMemo(() => {
    const all = new Set(data.slots.flatMap((slot) => slot.options.flatMap((option) => option.durations)));
    return [...all].sort((a, b) => a - b);
  }, [data.slots]);
  const duration = durationOptions.includes(choice.minutes) ? choice.minutes : durationOptions[0];
  const period = Object.hasOwn(PERIODS, choice.period) ? choice.period : 'all';

  // Days with a session of that length, each with every tutor's hours.
  const days = useMemo(() => {
    const known = new Set(data.tutors.map((tutor) => tutor.id));
    const byDay = new Map();
    for (const slot of data.slots) {
      const start = new Date(slot.startTimestamp);
      const hour = { start, end: new Date(start.getTime() + duration * MS_PER_MINUTE) };
      for (const { tutorId, durations } of slot.options) {
        if (!known.has(tutorId) || !durations.includes(duration)) continue;
        const key = localDayKey(start);
        if (!byDay.has(key)) byDay.set(key, { key, date: start, hoursByTutor: new Map() });
        const { hoursByTutor } = byDay.get(key);
        if (!hoursByTutor.has(tutorId)) hoursByTutor.set(tutorId, []);
        hoursByTutor.get(tutorId).push(hour);
      }
    }
    return [...byDay.values()];
  }, [data.slots, data.tutors, duration]);

  const hoursOn = (day, tutor) => (day.hoursByTutor.get(tutor.id) ?? [])
    .filter((hour) => PERIODS[period](hour.start.getHours()));

  // The package block names no tutor: it shows a price only if they all charge the same.
  const packagePrice = commonPrice(data.tutors.filter((tutor) => tutor.acceptsPackages).map((tutor) => tutor.pricePerHour));

  const activeDay = days.find((day) => day.key === choice.day) ?? days[0] ?? null;

  /** First day after the open one with hours of that tutor; if none, an earlier one. */
  const nextDayOf = (tutor) => {
    const open = days.filter((day) => hoursOn(day, tutor).length > 0);
    const day = open.find(({ key }) => key > activeDay.key) ?? open[0];
    return day
      ? { label: `${formats.weekday.format(day.date)} ${formats.dayMonth.format(day.date)}`, onSelect: () => choose({ day: day.key }) }
      : null;
  };

  const book = (hour, tutor) => {
    const bookingUrl = routes.BOOK_SESSION({
      tutorId: tutor.id,
      courseId,
      start: hour.start,
      end: hour.end,
      tutorName: tutor.name,
      course: courseName,
      location: 'Virtual',
    });
    // Anonymous visitor: sign in here, in a modal, and keep the choice (the
    // URL is also stored for the register → verify-email detour).
    if (!authLoading && !user?.isLoggedIn) {
      savePendingBooking(bookingUrl);
      setPendingAuthUrl(bookingUrl);
      return;
    }
    router.push(bookingUrl);
  };

  /** What a session of the chosen length costs with that tutor. */
  const sessionPrice = (tutor) => (tutor.pricePerHour ? t('courseAvailability.priceFor', {
    price: formatCurrency(computeSessionAmount({
      course: { basePrice: tutor.pricePerHour }, // already this tutor's own price
      startTimestamp: new Date(0),
      endTimestamp: new Date(duration * MS_PER_MINUTE),
    })),
    duration: t(`availability.calendar.duration.options.${duration}`),
  }) : null);

  // Whoever can give a session that day goes first; the server's order stays.
  const cards = data.tutors
    .map((tutor) => ({ tutor, hours: activeDay ? hoursOn(activeDay, tutor) : [] }))
    .sort((a, b) => Number(b.hours.length > 0) - Number(a.hours.length > 0));

  const emptyTextOf = (tutor) => {
    if (!days.some((day) => day.hoursByTutor.has(tutor.id))) return t('courseAvailability.noHoursAtAll');
    return t(activeDay.hoursByTutor.has(tutor.id) ? 'courseAvailability.noHoursPeriod' : 'courseAvailability.noHoursDay');
  };

  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-4" data-testid="course-availability">
      <div className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-[var(--elev-1)] sm:p-6">
        <div>
          <h2 id={`${uid}-title`} className="text-lg font-bold text-[var(--calico-ink)]">
            {t('courseAvailability.title')}
          </h2>
          <p className="text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.subtitle')}</p>
        </div>

        {status === 'loading' && <YarnLoader label={t('courseAvailability.loading')} className="py-12" />}

        {status === 'error' && (
          <div className="flex flex-col items-center gap-3 py-12 text-center" role="alert">
            <p className="text-sm text-[var(--calico-slate-700)]">{t('courseAvailability.error')}</p>
            <Button type="button" variant="outline" onClick={retry}>{t('courseAvailability.retry')}</Button>
          </div>
        )}

        {status === 'ready' && !activeDay && (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <h3 className="text-base font-semibold text-[var(--calico-ink)]">{t('courseAvailability.emptyTitle')}</h3>
            <p className="max-w-sm text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.emptyHint')}</p>
            <NotifyMeButton courseId={courseId} source="course_detail" />
          </div>
        )}

        {status === 'ready' && activeDay && (
          <>
            {durationOptions.length > 1 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby={`${uid}-duration`}>
                <span id={`${uid}-duration`} className="mr-1 text-sm font-medium text-[var(--calico-slate-700)]">
                  {t('availability.calendar.duration.label')}
                </span>
                {durationOptions.map((minutes) => (
                  <Button
                    key={minutes}
                    type="button"
                    size="lg"
                    className="px-4"
                    variant={duration === minutes ? 'cta' : 'outline'}
                    aria-pressed={duration === minutes}
                    onClick={() => choose({ minutes })}
                  >
                    {t(`availability.calendar.duration.options.${minutes}`)}
                  </Button>
                ))}
              </div>
            )}

            <div
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6"
              role="group"
              aria-label={t('courseAvailability.daysLabel')}
            >
              {days.map((day) => {
                const selected = day.key === activeDay.key;
                return (
                  <Button
                    key={day.key}
                    type="button"
                    variant={selected ? 'cta' : 'outline'}
                    aria-pressed={selected}
                    aria-label={formats.longDay.format(day.date)}
                    className="h-auto min-w-16 flex-col gap-0 px-3 py-2"
                    onClick={() => choose({ day: day.key })}
                  >
                    <span className="text-xs capitalize">{formats.weekday.format(day.date)}</span>
                    <span className="text-sm font-semibold">{formats.dayMonth.format(day.date)}</span>
                  </Button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label={t('courseAvailability.periodLabel')}>
              {Object.keys(PERIODS).map((id) => (
                <Button
                  key={id}
                  type="button"
                  size="lg"
                  className="grow px-2 sm:grow-0 sm:px-4"
                  variant={period === id ? 'cta' : 'outline'}
                  aria-pressed={period === id}
                  onClick={() => choose({ period: id })}
                >
                  {t(`courseAvailability.periods.${id}`)}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>

      {status === 'ready' && data.tutors.some((tutor) => tutor.acceptsPackages) && (
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-2xl px-4 text-left font-semibold"
            aria-expanded={showPackages}
            aria-controls={`${uid}-packages`}
            onClick={() => setShowPackages((open) => !open)}
          >
            <Layers className="text-[var(--calico-orange-text)]" aria-hidden="true" />
            <span className="flex-1">{t('courseAvailability.packagesToggle', { percent: MAX_PACKAGE_DISCOUNT })}</span>
            <ChevronDown className={showPackages ? 'rotate-180' : undefined} aria-hidden="true" />
          </Button>
          <div id={`${uid}-packages`} hidden={!showPackages}>
            {showPackages && <PackageOffer pricePerHour={packagePrice} courseId={courseId} />}
          </div>
        </div>
      )}

      {status === 'ready' && data.tutors.length > 0 && (
        <>
          {/* Only the first letter: "capitalize" would give "22 De Diciembre". */}
          <h3 className="text-base font-semibold text-[var(--calico-ink)] first-letter:uppercase">
            {activeDay ? formats.longDay.format(activeDay.date) : t('courseAvailability.tutorsTitle')}
          </h3>
          {/* Same height for all; opening one tutor's hours only makes its own row grow. */}
          <ul className="grid auto-rows-fr grid-cols-1 gap-3 has-[[data-expanded]]:auto-rows-auto xl:grid-cols-2">
            {cards.map(({ tutor, hours }) => (
              <TutorHoursCard
                key={tutor.id}
                tutor={tutor}
                courseId={courseId}
                hasBioLine={data.tutors.some(({ bio }) => bio)}
                price={sessionPrice(tutor)}
                hours={hours}
                emptyText={hours.length === 0 ? emptyTextOf(tutor) : ''}
                formatTime={(date) => formats.time.format(date)}
                nextDay={activeDay && hours.length === 0 ? nextDayOf(tutor) : null}
                onBook={(hour) => book(hour, tutor)}
              />
            ))}
          </ul>
        </>
      )}

      <AuthModal
        key={pendingAuthUrl || 'closed'}
        isOpen={!!pendingAuthUrl}
        bookingUrl={pendingAuthUrl}
        onClose={() => setPendingAuthUrl(null)}
        onAuthenticated={() => {
          const target = pendingAuthUrl;
          setPendingAuthUrl(null);
          // Handoff fulfilled in place: the stored copy must not linger.
          clearPendingBooking();
          if (target) router.push(target);
        }}
      />
    </section>
  );
}
