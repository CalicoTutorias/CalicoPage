'use client';

import { useI18n } from '../../../lib/i18n';
import { WEEK_DAYS } from '@/shared/availability/working-hours';
import './WeekDayPicker.css';

/** Full weekday name of a `dayOfWeek` (0 = Sunday). */
export function weekDayName(dayOfWeek, locale) {
  // 7 January 2024 was a Sunday.
  return new Date(2024, 0, 7 + dayOfWeek).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-CO', { weekday: 'long' });
}

/**
 * One button per weekday, Monday first, to mark as many as needed.
 *
 * @param {{ label: string, value: number[], onChange: (days: number[]) => void }} props
 */
export default function WeekDayPicker({ label, value, onChange }) {
  const { locale } = useI18n();

  return (
    <div className="week-day-picker" role="group" aria-label={label}>
      {WEEK_DAYS.map((day) => {
        const name = weekDayName(day, locale);
        const active = value.includes(day);
        return (
          // eslint-disable-next-line no-restricted-syntax -- a day that can be marked, not an action
          <button
            key={day}
            type="button"
            className={`week-day-picker__day${active ? ' week-day-picker__day--active' : ''}`}
            aria-pressed={active}
            aria-label={name}
            onClick={() => onChange(active ? value.filter((d) => d !== day) : [...value, day])}
          >
            {name.slice(0, 3)}
          </button>
        );
      })}
    </div>
  );
}
