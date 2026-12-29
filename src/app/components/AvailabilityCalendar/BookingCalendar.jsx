'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { dayKey, MonthCalendar } from '@/components/ui/month-calendar';
import { useI18n } from '@/lib/i18n';
import { daysOf, durationsOf } from './bookingHours';
import DurationPicker from './DurationPicker';

/** A title further down than this share of the screen leaves its hours out of sight. */
const VISIBLE_SHARE = 0.5;

/** Local midnight of a 'YYYY-MM-DD'. */
const dateOf = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};
const sameMonth = (a, b) => a.slice(0, 7) === b.slice(0, 7);

/** The open day: the chosen one while it is in the calendar; if not, the first with hours of that length. */
function openDayKey(slots, days, chosen) {
  const known = chosen && slots.some((slot) => dayKey(new Date(slot.startTimestamp)) === chosen);
  return known ? chosen : days[0].key;
}

/**
 * Picks the length and the day of a session, and shows the hours of that day:
 * the same calendar for a course (every tutor) and for a tutor's profile. Only
 * the lengths someone offers appear and only the days with an hour of that
 * length can be picked. If a new length leaves the chosen day without hours,
 * it says so and offers the next day.
 *
 * Several hours are a package: the calendar keeps only the tutors who sell them,
 * and the hour picked is the one of the first session, of the shortest length.
 *
 * @param {object} props
 * @param {Array} props.slots   see bookingHours.js; at least one
 * @param {{ day: string|null, minutes: number, hours?: number|null }} props.choice   kept by the screen
 * @param {{ slots: Array, hours: number|null }|null} [props.packages]   see packagesOf
 * @param {(change: object) => void} props.onChoose
 * @param {(hours: Array, minutes: number) => import('react').ReactNode} props.children   the hours of the day
 * @param {import('react').ReactNode} [props.below]   goes under the calendar
 */
export default function BookingCalendar({ slots: allSlots, packages = null, choice, onChoose, children, below }) {
  const { t, locale } = useI18n();
  const dayTitle = useRef(null);
  // The calendar opens on the month of its day when it is mounted. It is mounted
  // again only when the day changes month from outside, never while it is in use.
  const [jumps, setJumps] = useState(0);

  const packageHours = packages?.hours ?? null;
  const slots = packageHours ? packages.slots : allSlots;
  const durations = useMemo(() => durationsOf(allSlots), [allSlots]);
  const minutesFor = (value, isPackage) => {
    if (isPackage) return durationsOf(packages.slots)[0];
    return durations.includes(value) ? value : durations[0];
  };
  const minutes = minutesFor(choice.minutes, packageHours);
  const days = useMemo(() => daysOf(slots, minutes), [slots, minutes]);
  const available = useMemo(() => new Set(days.map(({ key }) => key)), [days]);

  const openKey = openDayKey(slots, days, choice.day);
  const hours = days.find(({ key }) => key === openKey)?.hours ?? [];
  const nextDay = days.find(({ key }) => key > openKey) ?? days[0];

  const localeTag = locale === 'en' ? 'en-US' : 'es-CO';
  const longDay = (key) => dateOf(key).toLocaleDateString(localeTag, { weekday: 'long', day: 'numeric', month: 'long' });
  const durationName = (value) => t(`availability.calendar.duration.options.${value}`);

  // On a phone the hours are below the calendar: picking a day takes there.
  const chooseDay = (date) => {
    onChoose({ day: dayKey(date) });
    const title = dayTitle.current;
    if (!title || title.getBoundingClientRect().top < window.innerHeight * VISIBLE_SHARE) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    title.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  };

  const chooseLength = (change) => {
    const nextSlots = change.hours ? packages.slots : allSlots;
    const nextMinutes = minutesFor(change.minutes ?? choice.minutes, change.hours);
    const nextKey = openDayKey(nextSlots, daysOf(nextSlots, nextMinutes), choice.day);
    if (!sameMonth(nextKey, openKey)) setJumps((n) => n + 1);
    onChoose(change);
  };

  const goToNextDay = () => {
    if (!sameMonth(nextDay.key, openKey)) setJumps((n) => n + 1);
    onChoose({ day: nextDay.key });
    // The button goes away: leave the keyboard on the day it opened.
    dayTitle.current?.focus({ preventScroll: true });
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[var(--space-4)] md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:gap-[var(--space-5)]">
      <div className="flex min-w-0 flex-col gap-[var(--space-3)]">
        <DurationPicker
          durations={durations}
          minutes={minutes}
          packageHours={packageHours}
          withPackages={Boolean(packages)}
          onChange={chooseLength}
        />
        <MonthCalendar
          key={jumps}
          value={dateOf(openKey)}
          onChange={chooseDay}
          available={available}
          min={new Date(slots[0].startTimestamp)}
          max={new Date(slots.at(-1).startTimestamp)}
          className="mx-auto"
        />
        {below}
      </div>

      <div className="min-w-0">
        {/* Only the first letter: "capitalize" would give "22 De Diciembre". */}
        <h3
          ref={dayTitle}
          tabIndex={-1}
          aria-live="polite"
          className="scroll-mt-24 text-[length:var(--type-body-lg)] font-semibold text-[var(--calico-ink)] outline-none first-letter:uppercase"
        >
          {longDay(openKey)}
        </h3>
        {packageHours && (
          <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
            {t('packages.picker.first', { duration: durationName(minutes), hours: packageHours })}
          </p>
        )}
        {hours.length > 0 ? children(hours, minutes) : (
          <div className="mt-[var(--space-2)] flex flex-col items-start gap-[var(--space-2)] rounded-[var(--radius-lg)] bg-[var(--role-soft)] p-[var(--space-3)] text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
            <p>{t('availability.calendar.noHoursForDuration', { duration: durationName(minutes) })}</p>
            <Button type="button" variant="secondary" onClick={goToNextDay}>
              {t('availability.calendar.goToDay', { day: longDay(nextDay.key) })}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
