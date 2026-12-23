'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Loader2, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { useAuth } from '@/app/context/SecureAuthContext';
import AuthModal from '@/app/components/AuthModal/AuthModal';
import PackageOffer from '@/app/components/PackageOffer/PackageOffer';
import NotifyMeButton from '@/app/components/NotifyMeButton/NotifyMeButton';
import { savePendingBooking, clearPendingBooking } from '@/app/services/utils/pendingBooking';
import { commonPrice } from '@/shared/payments/tutor-price';
import { computeSessionAmount } from '@/shared/payments/session-amount';
import { DEFAULT_SESSION_MINUTES } from '@/shared/sessions/session-duration';

const MS_PER_MINUTE = 60_000;

/** Local calendar day of an instant, as YYYY-MM-DD (the student's time zone). */
function localDayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatRating(rating) {
  return Number(rating).toFixed(1);
}

/**
 * A course's joint availability (plan F8.6). Students care about getting a
 * session soon more than about picking a tutor, so choosing a course shows the
 * hours someone can teach it and, at each hour, who — with their rating in this
 * course. Tapping a tutor books that hour with them. The hours come from the
 * server with the booking rules already applied (GET /api/courses/[id]/availability).
 * Each tutor has their own price: `onTutorsLoaded` hands them to the page.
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
  const [durationMinutes, setDurationMinutes] = useState(DEFAULT_SESSION_MINUTES);
  const [selectedDay, setSelectedDay] = useState(null);
  // Booking URL held while an anonymous visitor signs in; truthy = modal open.
  const [pendingAuthUrl, setPendingAuthUrl] = useState(null);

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

  const tutorsById = useMemo(() => new Map(data.tutors.map((tutor) => [tutor.id, tutor])), [data.tutors]);

  // Lengths someone offers; the chosen one falls back to the shortest offered.
  const durationOptions = useMemo(() => {
    const all = new Set(data.slots.flatMap((slot) => slot.options.flatMap((option) => option.durations)));
    return [...all].sort((a, b) => a - b);
  }, [data.slots]);
  const duration = durationOptions.includes(durationMinutes) ? durationMinutes : durationOptions[0];

  // Hours with at least one tutor for that length, grouped by the student's day.
  const days = useMemo(() => {
    const byDay = new Map();
    for (const slot of data.slots) {
      const options = slot.options.filter((option) => option.durations.includes(duration) && tutorsById.has(option.tutorId));
      if (options.length === 0) continue;
      const start = new Date(slot.startTimestamp);
      const key = localDayKey(start);
      if (!byDay.has(key)) byDay.set(key, { key, date: start, slots: [] });
      byDay.get(key).slots.push({ start, end: new Date(start.getTime() + duration * MS_PER_MINUTE), options });
    }
    return [...byDay.values()];
  }, [data.slots, duration, tutorsById]);

  // The package block names no tutor: it shows a price only if they all charge the same.
  const packagePrice = commonPrice(data.tutors.filter((tutor) => tutor.acceptsPackages).map((tutor) => tutor.pricePerHour));

  const activeDay = days.find((day) => day.key === selectedDay) ?? days[0] ?? null;

  const book = (slot, tutor) => {
    const bookingUrl = routes.BOOK_SESSION({
      tutorId: tutor.id,
      courseId,
      start: slot.start,
      end: slot.end,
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

  const ratingText = (tutor) => (tutor.reviewCount > 0
    ? t(tutor.reviewCount === 1 ? 'courseAvailability.ratingOne' : 'courseAvailability.ratingMany', {
      rating: formatRating(tutor.rating),
      count: tutor.reviewCount,
    })
    : t('courseAvailability.newTutor'));

  const ratingBadge = (tutor) => (tutor.reviewCount > 0 ? (
    <span className="inline-flex items-center gap-0.5 text-xs text-[var(--calico-slate-500)]" aria-hidden="true">
      <Star className="w-3 h-3 text-[var(--calico-orange)]" fill="currentColor" />
      {formatRating(tutor.rating)}
      <span className="text-[var(--calico-slate-400)]">({tutor.reviewCount})</span>
    </span>
  ) : (
    <span className="text-xs text-[var(--calico-green-success)]" aria-hidden="true">
      {t('courseAvailability.newTutor')}
    </span>
  ));

  /** What the session on that slot costs with that tutor. */
  const sessionPrice = (tutor, slot) => formatCurrency(computeSessionAmount({
    course: { basePrice: tutor.pricePerHour }, // already this tutor's own price
    startTimestamp: slot.start,
    endTimestamp: slot.end,
  }));

  let body;
  if (status === 'loading') {
    body = (
      <div className="flex flex-col items-center justify-center py-12" role="status">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--calico-orange)]" aria-hidden="true" />
        <p className="mt-3 text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.loading')}</p>
      </div>
    );
  } else if (status === 'error') {
    body = (
      <div className="flex flex-col items-center gap-3 py-12 text-center" role="alert">
        <p className="text-sm text-[var(--calico-slate-700)]">{t('courseAvailability.error')}</p>
        <Button type="button" variant="outline" onClick={retry}>{t('courseAvailability.retry')}</Button>
      </div>
    );
  } else if (!activeDay) {
    body = (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <h3 className="text-base font-semibold text-[var(--calico-ink)]">{t('courseAvailability.emptyTitle')}</h3>
        <p className="max-w-sm text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.emptyHint')}</p>
        <NotifyMeButton courseId={courseId} source="course_detail" />
      </div>
    );
  } else {
    body = (
      <>
        {durationOptions.length > 1 && (
          <div className="mb-4" role="group" aria-labelledby={`${uid}-duration`}>
            <p id={`${uid}-duration`} className="mb-2 text-xs font-semibold uppercase tracking-widest text-[var(--calico-slate-400)]">
              {t('availability.calendar.duration.label')}
            </p>
            <div className="flex flex-wrap gap-2">
              {durationOptions.map((minutes) => (
                <Button
                  key={minutes}
                  type="button"
                  size="sm"
                  variant={duration === minutes ? 'cta' : 'outline'}
                  aria-pressed={duration === minutes}
                  onClick={() => setDurationMinutes(minutes)}
                >
                  {t(`availability.calendar.duration.options.${minutes}`)}
                </Button>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--calico-slate-500)]">{t('availability.calendar.duration.hint')}</p>
          </div>
        )}

        <div
          className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1"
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
                onClick={() => setSelectedDay(day.key)}
              >
                <span className="text-xs capitalize">{formats.weekday.format(day.date)}</span>
                <span className="text-sm font-semibold">{formats.dayMonth.format(day.date)}</span>
              </Button>
            );
          })}
        </div>

        {/* Only the first letter: "capitalize" would give "22 De Diciembre". */}
        <h3 className="mb-1 text-sm font-semibold text-[var(--calico-ink)] first-letter:uppercase">
          {formats.longDay.format(activeDay.date)}
        </h3>
        <ul className="divide-y divide-[var(--calico-slate-100)]">
          {activeDay.slots.map((slot) => {
            const range = t('courseAvailability.timeRange', {
              start: formats.time.format(slot.start),
              end: formats.time.format(slot.end),
            });
            return (
              <li key={slot.start.toISOString()} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <span className="w-40 shrink-0 text-sm font-semibold tabular-nums text-[var(--calico-ink)]">{range}</span>
                <div className="flex flex-wrap gap-2">
                  {slot.options.map(({ tutorId }) => {
                    const tutor = tutorsById.get(tutorId);
                    const price = tutor.pricePerHour ? sessionPrice(tutor, slot) : null;
                    return (
                      <Button
                        key={tutorId}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto max-w-full py-1.5"
                        aria-label={t(price ? 'courseAvailability.bookWithPrice' : 'courseAvailability.bookWith', {
                          time: range, tutor: tutor.name, rating: ratingText(tutor), price,
                        })}
                        onClick={() => book(slot, tutor)}
                      >
                        <span className="truncate font-medium">{tutor.name}</span>
                        {ratingBadge(tutor)}
                        {price && <span className="text-xs font-semibold tabular-nums">{price}</span>}
                      </Button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="rounded-2xl bg-white px-4 py-5 shadow-sm sm:px-6"
      data-testid="course-availability"
    >
      <h2 id={`${uid}-title`} className="text-lg font-bold text-[var(--calico-ink)]">
        {t('courseAvailability.title')}
      </h2>
      <p className="mb-4 text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.subtitle')}</p>

      {status === 'ready' && data.tutors.some((tutor) => tutor.acceptsPackages) && (
        <div className="mb-6">
          <PackageOffer pricePerHour={packagePrice} courseId={courseId} courseName={courseName} />
        </div>
      )}

      {body}

      {status === 'ready' && data.tutors.length > 0 && (
        <div className="mt-6 border-t border-[var(--calico-slate-100)] pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-[var(--calico-slate-400)]">
            {t('courseAvailability.tutorsTitle')}
          </h3>
          <ul className="divide-y divide-[var(--calico-slate-100)]">
            {data.tutors.map((tutor) => (
              <li key={tutor.id}>
                <Link
                  href={routes.TUTOR_DETAIL(tutor.id, { courseId })}
                  className="flex items-center justify-between gap-3 py-2 text-sm text-[var(--calico-slate-700)] hover:text-[var(--calico-orange-text)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{tutor.name}</span>
                    {ratingBadge(tutor)}
                    <span className="sr-only">{ratingText(tutor)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs">
                    {tutor.pricePerHour && (
                      <span className="mr-2 font-semibold tabular-nums">
                        {t('courseAvailability.perHour', { price: formatCurrency(tutor.pricePerHour) })}
                      </span>
                    )}
                    {t('courseAvailability.viewProfile')}
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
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
