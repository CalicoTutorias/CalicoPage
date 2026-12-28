'use client';

import { FilterSelect } from '@/components/ui/filters';
import { useI18n } from '@/lib/i18n';
import { CALENDAR_SYNC_MODE_AVAILABLE, CALENDAR_SYNC_MODE_BUSY } from '@/shared/availability/bookable-blocks';
import { WORKING_HOUR_OPTIONS } from '@/shared/availability/working-hours';
import WeekDayPicker from '../WeekDayPicker/WeekDayPicker';

const MODES = [
  { value: CALENDAR_SYNC_MODE_BUSY, key: 'modeBusy', recommended: true },
  { value: CALENDAR_SYNC_MODE_AVAILABLE, key: 'modeAvailable' },
];
const LEGEND = 'mb-1 text-[length:var(--type-body-sm)] font-semibold';
const HINT = 'text-[length:var(--type-caption)] text-[var(--calico-body-muted)]';
const CHOICE =
  'flex cursor-pointer gap-3 rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] px-3 py-2.5 text-[length:var(--type-body-sm)] hover:border-[var(--role-line)] has-checked:border-[var(--role-line)] has-checked:bg-[var(--role-soft)] has-focus-visible:ring-2 has-focus-visible:ring-[var(--role-text)]';
const INPUT = 'mt-1 size-4 shrink-0 accent-[var(--role-solid)] outline-none';

const Tag = ({ children }) => (
  <span className="ml-2 inline-block rounded-full bg-[var(--card)] px-2 text-[length:var(--type-xs)] font-semibold text-[var(--role-text)]">{children}</span>
);

function hourLabel(hhmm, locale) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2024, 0, 7, h, m).toLocaleTimeString(locale === 'en' ? 'en-US' : 'es-CO', {
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

/**
 * What the tutor's events mean, which Google calendars to read and, when events
 * mean "busy" and there are no weekly hours yet, between what hours they could
 * teach: Google knows when they are busy, not when they want to teach.
 */
export default function CalendarFields({ calendars, value, onChange, weeklyHours, workingHours, onWorkingHoursChange }) {
  const { t, locale } = useI18n();
  if (!calendars) return <p role="status" className={HINT}>{t('calendarPicker.loading')}</p>;
  // Every Google account has at least one calendar: none means it failed.
  if (calendars.length === 0) {
    return <p role="status" className="text-[length:var(--type-caption)] text-[var(--calico-danger-strong)]">{t('calendarPicker.loadError')}</p>;
  }

  const isBusy = value.mode === CALENDAR_SYNC_MODE_BUSY;
  const hours = WORKING_HOUR_OPTIONS.map((hour) => ({ value: hour, label: hourLabel(hour, locale) }));
  const toggle = (id) => onChange({
    ...value, ids: value.ids.includes(id) ? value.ids.filter((other) => other !== id) : [...value.ids, id],
  });

  return (
    <>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className={LEGEND}>{t('calendarPicker.modeTitle')}</legend>
        {MODES.map(({ value: mode, key, recommended }) => (
          <label key={mode} className={CHOICE}>
            <input
              type="radio" name="syncMode" className={INPUT} checked={value.mode === mode}
              onChange={() => onChange({ ...value, mode })}
            />
            <span className="min-w-0">
              <span className="font-semibold">{t(`calendarPicker.${key}Label`)}</span>
              {recommended && <Tag>{t('calendarPicker.recommended')}</Tag>}
              <span className={`block ${HINT}`}>{t(`calendarPicker.${key}Desc`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className={LEGEND}>{t(isBusy ? 'calendarPicker.calendarsBusy' : 'calendarPicker.calendarsAvailable')}</legend>
        <p className={HINT}>{t(isBusy ? 'calendarPicker.calendarsBusyHint' : 'calendarPicker.calendarsAvailableHint')}</p>
        {calendars.map((calendar) => (
          <label key={calendar.id} className={CHOICE}>
            <input type="checkbox" className={INPUT} checked={value.ids.includes(calendar.id)} onChange={() => toggle(calendar.id)} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span
                className="mr-2 inline-block size-3 rounded-full"
                style={{ background: calendar.backgroundColor ?? 'var(--calico-blue-tutor)' }}
                aria-hidden="true"
              />
              {calendar.summary}
              {calendar.primary && <Tag>{t('calendarPicker.primaryBadge')}</Tag>}
            </span>
          </label>
        ))}
        <p className={HINT}>{t('calendarPicker.otherAccountHint')}</p>
      </fieldset>

      {isBusy && (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className={LEGEND}>{t('calendarPicker.hoursTitle')}</legend>
          {weeklyHours > 0 ? <p className={HINT}>{t('calendarPicker.hoursExisting', { hours: weeklyHours })}</p> : (
            <>
              <p className={HINT}>{t('calendarPicker.hoursDesc')}</p>
              <WeekDayPicker
                label={t('calendarPicker.hoursDays')}
                value={workingHours.days}
                onChange={(days) => onWorkingHoursChange({ ...workingHours, days })}
              />
              <div className="grid grid-cols-2 gap-[var(--space-2)]">
                {[['startTime', 'hoursFrom'], ['endTime', 'hoursTo']].map(([field, label]) => (
                  <FilterSelect
                    key={field}
                    label={t(`calendarPicker.${label}`)}
                    value={workingHours[field]}
                    onChange={(hour) => onWorkingHoursChange({ ...workingHours, [field]: hour })}
                    options={hours}
                  />
                ))}
              </div>
            </>
          )}
        </fieldset>
      )}
    </>
  );
}
