'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import {
  CALENDAR_SYNC_MODE_BUSY,
  chosenSyncMode,
  syncCalendarIdsOf,
} from '@/shared/availability/bookable-blocks';
import { DEFAULT_WORKING_HOURS, WORKING_HOURS_ERROR, workingHoursError } from '@/shared/availability/working-hours';
import { acceptsPackages } from '@/shared/payments/package-math';
import { maxGroupSizeOf } from '@/shared/sessions/group-session';
import { maxHoursPerDayOf, maxSessionMinutesOf } from '@/shared/sessions/session-duration';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import CalendarService from '../../services/integrations/CalendarService';
import GoogleCalendarButton from '../GoogleCalendarButton/GoogleCalendarButton';
import CalendarFields from './CalendarFields';
import ColorFields from './ColorFields';
import Dialog from './Dialog';
import SessionFields from './SessionFields';
import { readBlockColors, saveBlockColors } from './blockColors';

const preferencesOf = (schedule) => ({
  maxSessionMinutes: maxSessionMinutesOf(schedule),
  maxHoursPerDay: maxHoursPerDayOf(schedule),
  maxGroupSize: maxGroupSizeOf(schedule),
  acceptsPackages: acceptsPackages(schedule),
});

/** The fields of `next` that are not as in `saved`. */
const changesOf = (next, saved) => Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== saved[key]));
const isEmpty = (object) => Object.keys(object).length === 0;
const sameIds = (a, b) => [...a].sort().join() === [...b].sort().join();

/**
 * "Configurar": Google Calendar, how students may book and the colours of the
 * calendar, saved with one button. Render it only while it is open.
 *
 *   schedule    – the tutor's row of `schedules`, or null
 *   connected   – Google Calendar is connected
 *   weeklyHours – hours a week the tutor already set by hand
 *   publish     – opened to choose the calendar (just connected, or nothing
 *                 published yet): saving sends the calendar choice as it is,
 *                 without having to touch it
 *   onSaved     – (what) => void, `what`: { preferences } or { calendar: { ids, names, mode } }
 */
export default function SettingsPanel({ schedule, connected, weeklyHours, publish = false, onClose, onSaved }) {
  const { t } = useI18n();
  const [savedPreferences, setSavedPreferences] = useState(() => preferencesOf(schedule));
  const [preferences, setPreferences] = useState(savedPreferences);
  const [savedColors] = useState(readBlockColors);
  const [colors, setColors] = useState(savedColors);

  const [calendars, setCalendars] = useState(null); // null while they load
  const [savedCalendar, setSavedCalendar] = useState(null);
  const [calendar, setCalendar] = useState(null); // { ids, mode }
  const [workingHours, setWorkingHours] = useState(DEFAULT_WORKING_HOURS);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [askingToClose, setAskingToClose] = useState(false);

  useEffect(() => {
    if (!connected) return undefined;
    let active = true;
    CalendarService.listCalendars().then((list) => {
      if (!active) return;
      const chosenIds = syncCalendarIdsOf(schedule);
      // One deleted or no longer shared cannot be read: leave it out.
      const stillThere = chosenIds.filter((id) => list.some((c) => c.id === id));
      const primary = list.find((c) => c.primary) ?? list[0];
      const start = {
        ids: stillThere.length > 0 || !primary ? stillThere : [primary.id],
        mode: chosenIds.length > 0 ? chosenSyncMode(schedule) : CALENDAR_SYNC_MODE_BUSY,
      };
      setCalendars(list);
      setSavedCalendar(start);
      setCalendar(start);
    });
    return () => { active = false; };
    // Only when it opens or connects: a reload of the page behind must not undo
    // what the tutor is choosing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const asksHours = calendar?.mode === CALENDAR_SYNC_MODE_BUSY && weeklyHours === 0;
  const changedPreferences = changesOf(preferences, savedPreferences);
  const calendarChanged = connected && calendar !== null
    && (calendar.mode !== savedCalendar.mode || !sameIds(calendar.ids, savedCalendar.ids) || workingHours !== DEFAULT_WORKING_HOURS);
  const savesCalendar = connected && (publish || calendarChanged);
  const colorsChanged = !isEmpty(changesOf(colors, savedColors));
  const dirty = !isEmpty(changedPreferences) || calendarChanged || colorsChanged;

  // Also going to Google to connect, or reloading, would lose them.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const calendarError = () => {
    if (!savesCalendar) return '';
    if (calendars.length === 0) return t('calendarPicker.loadError');
    if (calendar.ids.length === 0) return t('calendarPicker.errorNoCalendar');
    const hoursError = asksHours ? workingHoursError(workingHours) : null;
    if (hoursError === WORKING_HOURS_ERROR.NO_DAYS) return t('calendarPicker.errorNoDays');
    return hoursError ? t('calendarPicker.errorRange') : '';
  };

  const save = async (event) => {
    event.preventDefault();
    const invalid = calendarError();
    setError(invalid);
    if (invalid) return;

    setSaving(true);
    if (!isEmpty(changedPreferences)) {
      const result = await AvailabilityService.updateMySchedule(changedPreferences);
      if (!result.success) {
        setSaving(false);
        setError(t('sessionPreferences.error'));
        return;
      }
      setSavedPreferences(preferences);
      onSaved({ preferences });
    }
    if (savesCalendar) {
      const result = await CalendarService.saveSyncSettings({
        calendarIds: calendar.ids,
        mode: calendar.mode,
        ...(asksHours ? { workingHours } : {}),
      });
      if (!result.success) {
        setSaving(false);
        setError(t('calendarPicker.saveError'));
        return;
      }
      onSaved({
        calendar: { ...calendar, names: calendar.ids.map((id) => calendars.find((c) => c.id === id)?.summary ?? id) },
      });
    }
    if (colorsChanged) saveBlockColors(colors);
    onClose();
  };

  const close = () => {
    if (saving) return;
    if (dirty && !askingToClose) setAskingToClose(true);
    else if (askingToClose) setAskingToClose(false); // Escape on the question goes back to the panel
    else onClose();
  };

  const footer = askingToClose ? (
    <div role="alert" className="flex w-full flex-wrap items-center justify-end gap-2">
      <p className="mr-auto text-[length:var(--type-body-sm)] font-semibold">{t('tutorAvailability.settings.unsaved')}</p>
      <Button key="discard" variant="danger" onClick={onClose}>{t('tutorAvailability.settings.discard')}</Button>
      <Button key="stay" autoFocus onClick={() => setAskingToClose(false)}>{t('tutorAvailability.settings.stay')}</Button>
    </div>
  ) : (
    <>
      {error && <p role="alert" className="w-full text-[length:var(--type-caption)] font-medium text-[var(--calico-danger-strong)]">{error}</p>}
      <Button key="cancel" variant="text" onClick={close} disabled={saving}>{t('tutorAvailability.cancel')}</Button>
      <Button
        key="save"
        type="submit"
        form="availability-settings"
        loading={saving}
        disabled={(!dirty && !savesCalendar) || (savesCalendar && calendar === null)}
      >
        {t(savesCalendar ? 'calendarPicker.save' : 'sessionPreferences.save')}
      </Button>
    </>
  );

  return (
    <Dialog shape="side" title={t('tutorAvailability.settings.title')} onClose={close} footer={footer}>
      <form id="availability-settings" onSubmit={save} noValidate className="flex flex-col divide-y divide-[var(--calico-slate-200)] [&>section]:py-[var(--space-4)] [&>section:first-child]:pt-[var(--space-1)]">
        <section className="flex flex-col gap-[var(--space-3)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">{t('calendarPicker.title')}</h3>
            {connected && <GoogleCalendarButton />}
          </div>
          <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t(connected ? 'calendarPicker.desc' : 'calendarPicker.connectDesc')}</p>
          {connected ? (
            <CalendarFields
              calendars={calendars}
              value={calendar}
              onChange={setCalendar}
              weeklyHours={weeklyHours}
              workingHours={workingHours}
              onWorkingHoursChange={setWorkingHours}
            />
          ) : <GoogleCalendarButton />}
        </section>
        <SessionFields value={preferences} onChange={setPreferences} />
        <ColorFields value={colors} onChange={setColors} />
      </form>
    </Dialog>
  );
}
