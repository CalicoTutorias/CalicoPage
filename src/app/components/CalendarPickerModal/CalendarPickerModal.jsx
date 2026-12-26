'use client';

import { useState, useEffect, useId } from 'react';
import { X, CalendarDays } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import CalendarService from '../../services/integrations/CalendarService';
import { Button } from '../../../components/ui/button';
import {
  CALENDAR_SYNC_MODE_AVAILABLE,
  CALENDAR_SYNC_MODE_BUSY,
} from '@/shared/availability/bookable-blocks';
import {
  DEFAULT_WORKING_HOURS,
  WEEK_DAYS,
  WORKING_HOUR_OPTIONS,
  WORKING_HOURS_ERROR,
  workingHoursError,
} from '@/shared/availability/working-hours';
import './CalendarPickerModal.css';

const RECURRING_SWATCHES = [
  { color: '#c3e8d0', label: 'Verde' },
  { color: '#bfdbfe', label: 'Azul' },
  { color: '#fde68a', label: 'Amarillo' },
  { color: '#fca5a5', label: 'Rojo' },
  { color: '#d9f99d', label: 'Lima' },
  { color: '#f9a8d4', label: 'Rosa' },
  { color: '#a5b4fc', label: 'Índigo' },
  { color: '#99f6e4', label: 'Turquesa' },
];

const ONETIME_SWATCHES = [
  { color: '#c4b5fd', label: 'Morado' },
  { color: '#6ee7b7', label: 'Esmeralda' },
  { color: '#fdba74', label: 'Naranja' },
  { color: '#7dd3fc', label: 'Celeste' },
  { color: '#f0abfc', label: 'Fucsia' },
  { color: '#fda4af', label: 'Coral' },
  { color: '#86efac', label: 'Verde claro' },
  { color: '#93c5fd', label: 'Azul claro' },
];

function ColorSwatchRow({ label, value, onChange, swatches, defaultColor }) {
  const active = value || defaultColor;
  return (
    <div className="cal-picker-color-row">
      <span className="cal-picker-color-row__label">{label}</span>
      <div className="cal-picker-color-row__swatches">
        {swatches.map((s) => (
          <button
            key={s.color}
            type="button"
            title={s.label}
            aria-label={s.label}
            aria-pressed={active === s.color}
            className={`cal-picker-swatch${active === s.color ? ' cal-picker-swatch--active' : ''}`}
            style={{ background: s.color }}
            onClick={() => onChange(s.color === active && value ? '' : s.color)}
          />
        ))}
      </div>
    </div>
  );
}

const MODES = [
  { value: CALENDAR_SYNC_MODE_BUSY, key: 'modeBusy', recommended: true },
  { value: CALENDAR_SYNC_MODE_AVAILABLE, key: 'modeAvailable' },
];

/** Full weekday name of a `dayOfWeek` (0 = Sunday). */
function dayName(dayOfWeek, locale) {
  // 7 January 2024 was a Sunday.
  return new Date(2024, 0, 7 + dayOfWeek).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-CO', { weekday: 'long' });
}

function hourLabel(hhmm, locale) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2024, 0, 7, h, m).toLocaleTimeString(locale === 'en' ? 'en-US' : 'es-CO', {
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

/** The first time, or when there are no weekly hours to subtract the events from. */
function WorkingHoursFields({ value, onChange }) {
  const { t, locale } = useI18n();
  const uid = useId();

  const toggleDay = (day) => onChange({
    ...value,
    days: value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day],
  });

  const hourSelect = (field, label) => (
    <div className="cal-picker-hours__field">
      <label htmlFor={`${uid}-${field}`}>{label}</label>
      <select
        id={`${uid}-${field}`}
        value={value[field]}
        onChange={(e) => onChange({ ...value, [field]: e.target.value })}
      >
        {WORKING_HOUR_OPTIONS.map((hour) => (
          <option key={hour} value={hour}>{hourLabel(hour, locale)}</option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <div className="cal-picker-days" role="group" aria-label={t('calendarPicker.hoursDays')}>
        {WEEK_DAYS.map((day) => {
          const name = dayName(day, locale);
          const active = value.days.includes(day);
          return (
            <button
              key={day}
              type="button"
              className={`cal-picker-day${active ? ' cal-picker-day--active' : ''}`}
              aria-pressed={active}
              aria-label={name}
              onClick={() => toggleDay(day)}
            >
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
      <div className="cal-picker-hours">
        {hourSelect('startTime', t('calendarPicker.hoursFrom'))}
        {hourSelect('endTime', t('calendarPicker.hoursTo'))}
      </div>
    </>
  );
}

/**
 * CalendarPickerModal
 *
 * Shown after OAuth connect (or when the tutor clicks "Change"). Asks what the
 * tutor's events mean, which Google calendars to read and, when events mean
 * "busy" and there are no weekly hours yet, between what hours they could teach.
 * With that, saving is enough to publish the schedule.
 *
 * Render it only while it is open. Props:
 *   onClose      – () => void
 *   currentIds   – string[]  (saved calendars; empty = never set up)
 *   currentMode  – 'available'|'busy'
 *   weeklyHours  – number    (hours a week the tutor already set by hand)
 *   onSaved      – ({ ids, names, mode }) => void
 */
export default function CalendarPickerModal({
  onClose,
  currentIds,
  currentMode,
  weeklyHours = 0,
  onSaved,
}) {
  const { t } = useI18n();
  const [calendars, setCalendars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [mode, setMode] = useState(currentIds.length > 0 ? currentMode : CALENDAR_SYNC_MODE_BUSY);
  const [workingHours, setWorkingHours] = useState(DEFAULT_WORKING_HOURS);
  const [error, setError] = useState('');
  const [recurringColor, setRecurringColor] = useState(() => localStorage.getItem('calico_block_recurring_color') || '');
  const [onetimeColor, setOnetimeColor] = useState(() => localStorage.getItem('calico_block_onetime_color') || '');

  // Only when it opens: a reload of the page behind must not undo what the
  // tutor is choosing.
  useEffect(() => {
    let active = true;
    CalendarService.listCalendars().then((list) => {
      if (!active) return;
      // Every Google account has at least one calendar: none means it failed.
      if (list.length === 0) setError(t('calendarPicker.loadError'));
      setCalendars(list);
      // One deleted or no longer shared cannot be read: leave it out.
      const stillThere = currentIds.filter((id) => list.some((c) => c.id === id));
      const primary = list.find((c) => c.primary) ?? list[0];
      setSelectedIds(stillThere.length > 0 || !primary ? stillThere : [primary.id]);
      setLoading(false);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isBusy = mode === CALENDAR_SYNC_MODE_BUSY;
  const asksHours = isBusy && weeklyHours === 0;

  const toggleCalendar = (id) => setSelectedIds((ids) => (
    ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
  ));

  const validate = () => {
    if (selectedIds.length === 0) return t('calendarPicker.errorNoCalendar');
    if (!asksHours) return '';
    const hoursError = workingHoursError(workingHours);
    if (hoursError === WORKING_HOURS_ERROR.NO_DAYS) return t('calendarPicker.errorNoDays');
    return hoursError ? t('calendarPicker.errorRange') : '';
  };

  const handleSave = async () => {
    const invalid = validate();
    setError(invalid);
    if (invalid) return;

    setSaving(true);
    // Persist colors to localStorage and notify grid
    if (recurringColor) localStorage.setItem('calico_block_recurring_color', recurringColor);
    else localStorage.removeItem('calico_block_recurring_color');
    if (onetimeColor) localStorage.setItem('calico_block_onetime_color', onetimeColor);
    else localStorage.removeItem('calico_block_onetime_color');
    window.dispatchEvent(new CustomEvent('calico-color-update'));

    const result = await CalendarService.saveSyncSettings({
      calendarIds: selectedIds,
      mode,
      ...(asksHours ? { workingHours } : {}),
    });
    setSaving(false);
    if (!result.success) {
      setError(t('calendarPicker.saveError'));
      return;
    }
    onSaved?.({
      ids: selectedIds,
      names: selectedIds.map((id) => calendars.find((c) => c.id === id)?.summary ?? id),
      mode,
    });
    onClose();
  };

  return (
    <div className="cal-picker-backdrop" role="dialog" aria-modal="true" aria-label={t('calendarPicker.title')}>
      <div className="cal-picker-modal">
        {/* Header */}
        <div className="cal-picker-header">
          <div className="cal-picker-header__title">
            <CalendarDays size={18} aria-hidden="true" />
            <span>{t('calendarPicker.title')}</span>
          </div>
          <button
            type="button"
            className="cal-picker-close"
            onClick={onClose}
            aria-label={t('calendarPicker.close')}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="cal-picker-body">
          <p className="cal-picker-desc">{t('calendarPicker.desc')}</p>

          {/* 1. What the events mean */}
          <div className="cal-picker-section-label">{t('calendarPicker.modeTitle')}</div>
          <div className="cal-picker-modes">
            {MODES.map(({ value, key, recommended }) => (
              <label key={value} className={`cal-picker-mode${mode === value ? ' cal-picker-mode--active' : ''}`}>
                <input
                  type="radio"
                  name="syncMode"
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                />
                <div>
                  <span className="cal-picker-mode__label">
                    {t(`calendarPicker.${key}Label`)}
                    {recommended && (
                      <span className="cal-picker-item__badge">{t('calendarPicker.recommended')}</span>
                    )}
                  </span>
                  <span className="cal-picker-mode__desc">{t(`calendarPicker.${key}Desc`)}</span>
                </div>
              </label>
            ))}
          </div>

          {/* 2. Which calendars */}
          <fieldset className="cal-picker-fieldset">
            <legend className="cal-picker-section-label">
              {t(isBusy ? 'calendarPicker.calendarsBusy' : 'calendarPicker.calendarsAvailable')}
            </legend>
            <p className="cal-picker-hint">
              {t(isBusy ? 'calendarPicker.calendarsBusyHint' : 'calendarPicker.calendarsAvailableHint')}
            </p>
            {loading ? (
              <p className="cal-picker-loading">{t('calendarPicker.loading')}</p>
            ) : (
              <div className="cal-picker-list">
                {calendars.map((cal) => {
                  const checked = selectedIds.includes(cal.id);
                  return (
                    <label key={cal.id} className={`cal-picker-item${checked ? ' cal-picker-item--selected' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleCalendar(cal.id)} />
                      <span
                        className="cal-picker-item__dot"
                        style={{ background: cal.backgroundColor ?? 'var(--calico-blue-tutor)' }}
                        aria-hidden="true"
                      />
                      <span className="cal-picker-item__name">
                        {cal.summary}
                        {cal.primary && (
                          <span className="cal-picker-item__badge">{t('calendarPicker.primaryBadge')}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <p className="cal-picker-hint cal-picker-hint--after">{t('calendarPicker.otherAccountHint')}</p>
          </fieldset>

          {/* 3. Between what hours: Google knows when they are busy, not when they want to teach */}
          {isBusy && (
            <>
              <div className="cal-picker-section-label cal-picker-section-label--spaced">
                {t('calendarPicker.hoursTitle')}
              </div>
              <p className="cal-picker-hint">
                {asksHours
                  ? t('calendarPicker.hoursDesc')
                  : t('calendarPicker.hoursExisting', { hours: weeklyHours })}
              </p>
              {asksHours && <WorkingHoursFields value={workingHours} onChange={setWorkingHours} />}
            </>
          )}

          {/* Block color pickers */}
          <details className="cal-picker-colors">
            <summary>{t('calendarPicker.colorsTitle')}</summary>
            <p className="cal-picker-colors-desc">{t('calendarPicker.colorsDesc')}</p>
            <div className="cal-picker-color-rows">
              <ColorSwatchRow
                label={t('calendarPicker.colorRecurringLabel')}
                defaultColor="#c3e8d0"
                value={recurringColor}
                onChange={setRecurringColor}
                swatches={RECURRING_SWATCHES}
              />
              <ColorSwatchRow
                label={t('calendarPicker.colorOnetimeLabel')}
                defaultColor="#a855f7"
                value={onetimeColor}
                onChange={setOnetimeColor}
                swatches={ONETIME_SWATCHES}
              />
            </div>
          </details>
        </div>

        {/* Footer */}
        <div className="cal-picker-footer">
          {error && <p className="cal-picker-error" role="alert">{error}</p>}
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            {t('calendarPicker.cancel')}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || loading}
          >
            {saving ? t('calendarPicker.saving') : t('calendarPicker.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
