'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { HourList } from '@/components/ui/hour-list';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import { DEFAULT_SESSION_MINUTES, SESSION_DURATIONS } from '@/shared/sessions/session-duration';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { SlotService } from '@/app/services/utils/SlotService';
import { readCourseChoice } from '@/app/services/utils/courseAvailabilityChoice';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import BookingCalendar from './BookingCalendar';
import { packagesOf, sessionPrice } from './bookingHours';
import PackagePrice from './PackagePrice';
import { useBookSession } from './useBookSession';
import { useHourFormat } from './useHourFormat';

const MS_PER_MINUTE = 60_000;

/**
 * One tutor's free hours in the shape BookingCalendar takes: each start with
 * the lengths that fit, away from what is booked plus the tutor's rest.
 */
function slotsOf(tutorId, { slots, bookedSessions, bufferMinutes, maxSessionMinutes }) {
  const taken = bookedSessions.map((session) => {
    const rest = (session.bufferMinutes ?? bufferMinutes) * MS_PER_MINUTE;
    return [new Date(session.startTimestamp).getTime() - rest, new Date(session.endTimestamp).getTime() + rest];
  });
  const durationsByStart = new Map();
  for (const minutes of SESSION_DURATIONS.filter((value) => value <= maxSessionMinutes)) {
    const free = SlotService.getAvailableSlots(SlotService.generateHourlySlotsFromAvailabilities(slots, minutes))
      .filter(({ startDateTime, endDateTime }) => !taken.some(([from, to]) => startDateTime < to && from < endDateTime));
    for (const { startDateTime } of free) {
      const start = startDateTime.getTime();
      durationsByStart.set(start, new Set(durationsByStart.get(start)).add(minutes));
    }
  }
  return [...durationsByStart]
    .sort(([a], [b]) => a - b)
    .map(([start, durations]) => ({
      startTimestamp: new Date(start).toISOString(),
      options: [{ tutorId, durations: [...durations] }],
    }));
}

/**
 * The calendar of one tutor, in their profile. The one of a course, with all
 * its tutors, is CourseAvailability; both use BookingCalendar.
 *
 * @param {object} props
 * @param {string} props.tutorId
 * @param {string} [props.tutorName]
 * @param {string} [props.course]   name of the course, for the booking
 * @param {string} [props.courseId]
 * @param {number|null} [props.pricePerHour]   what this tutor charges in that course
 * @param {boolean} [props.acceptsPackages]
 */
export default function AvailabilityCalendar({ tutorId, tutorName, course, courseId, pricePerHour = null, acceptsPackages = false }) {
  const { t, formatCurrency } = useI18n();
  const { book, buyPackage, authModal } = useBookSession();
  const formatHour = useHourFormat();
  const [status, setStatus] = useState('loading'); // loading | error | ready
  const [slots, setSlots] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  // Whoever comes from the course keeps the day and the length they had there.
  const [choice, setChoice] = useState(() => ({
    day: null, minutes: DEFAULT_SESSION_MINUTES, ...readCourseChoice(courseId),
  }));

  useEffect(() => {
    let active = true;
    AvailabilityService.getAvailabilitiesWithBookings(tutorId)
      .then((data) => {
        if (!active) return;
        setSlots(slotsOf(tutorId, data));
        setStatus('ready');
      })
      .catch((error) => {
        console.error('Error loading availability data:', error);
        if (active) setStatus('error');
      });
    return () => { active = false; };
  }, [tutorId, reloadKey]);

  const retry = () => {
    setStatus('loading');
    setReloadKey((key) => key + 1);
  };

  const packages = useMemo(
    () => packagesOf(slots, acceptsPackages && pricePerHour > 0 ? [tutorId] : [], choice.hours),
    [slots, acceptsPackages, pricePerHour, tutorId, choice.hours],
  );
  const packageHours = packages?.hours;

  const hourItems = (hours, minutes) => {
    const price = sessionPrice(pricePerHour, minutes);
    return hours.map((hour) => ({
      id: hour.start.toISOString(),
      label: formatHour(hour),
      content: packageHours ? <PackagePrice pricePerHour={pricePerHour} hours={packageHours} /> : price && formatCurrency(price),
      actionLabel: t('availability.calendar.slots.book'),
      hour,
    }));
  };

  if (status === 'loading') return <YarnLoader label={t('availability.calendar.loading')} className="py-[var(--space-6)]" />;

  if (status === 'error') {
    return (
      <Notice
        kind="error"
        action={<Button type="button" variant="secondary" onClick={retry}>{t('courseAvailability.retry')}</Button>}
      >
        {t('availability.calendar.errors.load')}
      </Notice>
    );
  }

  if (slots.length === 0) {
    return <EmptyState scene="noResults" title={t('availability.calendar.slots.noneTitle')} text={t('availability.calendar.slots.noneHint')} />;
  }

  return (
    <>
      <BookingCalendar slots={slots} packages={packages} choice={choice} onChoose={(change) => setChoice({ ...choice, ...change })}>
        {(hours, minutes) => (
          <HourList
            label={t('availability.calendar.slots.title')}
            hours={hourItems(hours, minutes)}
            onSelect={({ hour }) => {
              const session = { tutorId, courseId, start: hour.start, end: hour.end };
              if (packageHours) buyPackage({ ...session, hours: packageHours });
              else book({ ...session, tutorName, course });
            }}
            className="mt-[var(--space-2)]"
          />
        )}
      </BookingCalendar>
      {authModal}
    </>
  );
}
