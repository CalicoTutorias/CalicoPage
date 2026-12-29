'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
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
const COLUMN = 'flex min-w-0 flex-col gap-[var(--space-3)] [&>section]:rounded-[var(--radius-lg)] [&>section]:border [&>section]:border-[var(--calico-slate-200)] [&>section]:bg-[var(--card)] [&>section]:p-[var(--space-4)]';
const sameIds = (a, b) => [...a].sort().join() === [...b].sort().join();

/**
 * Google Calendar, how students may book and the colours of the calendar, saved
 * with one button, in sight while there is something to save.
 *
 *   schedule    – the tutor's row of `schedules`, or null
 *   connected   – Google Calendar is connected
 *   weeklyHours – hours a week the tutor already set by hand
 *   publish     – opened to choose the calendar (just connected, or nothing
 *                 published yet): it goes first, and saving sends the choice as
 *                 it is, without having to touch it
 *   onCalendarSaved – () => void, once the calendar choice was saved too
 */
export default function SettingsForm({ schedule, connected, weeklyHours, publish = false, onCalendarSaved }) {
  const { t } = useI18n();
  const [savedPreferences, setSavedPreferences] = useState(() => preferencesOf(schedule));
  const [preferences, setPreferences] = useState(savedPreferences);
  const [savedColors, setSavedColors] = useState(readBlockColors);
  const [colors, setColors] = useState(savedColors);

  const [calendars, setCalendars] = useState(null); // null while they load
  const [savedCalendar, setSavedCalendar] = useState(null);
  const [calendar, setCalendar] = useState(null); // { ids, mode }
  const [workingHours, setWorkingHours] = useState(DEFAULT_WORKING_HOURS);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const [leavingTo, setLeavingTo] = useState(null); // the link pressed with changes unsaved
  const router = useRouter();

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
    // Only when it opens or connects: loading again must not undo what the tutor
    // is choosing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const asksHours = calendar?.mode === CALENDAR_SYNC_MODE_BUSY && weeklyHours === 0;
  const changedPreferences = changesOf(preferences, savedPreferences);
  const calendarChanged = connected && calendar !== null
    && (calendar.mode !== savedCalendar.mode || !sameIds(calendar.ids, savedCalendar.ids) || workingHours !== DEFAULT_WORKING_HOURS);
  const savesCalendar = connected && (publish || calendarChanged);
  const colorsChanged = !isEmpty(changesOf(colors, savedColors));
  const dirty = !isEmpty(changedPreferences) || calendarChanged || colorsChanged;

  // Reloading, going to Google to connect or following a link would lose them.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => event.preventDefault();
    const ask = (event) => {
      const link = event.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin) return; // `beforeunload` asks
      event.preventDefault();
      event.stopPropagation();
      setLeavingTo(url.pathname + url.search + url.hash);
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', ask, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', ask, true);
    };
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
    setJustSaved(false);
    if (!isEmpty(changedPreferences)) {
      const result = await AvailabilityService.updateMySchedule(changedPreferences);
      if (!result.success) {
        setSaving(false);
        setError(t('sessionPreferences.error'));
        return;
      }
      setSavedPreferences(preferences);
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
      setSavedCalendar(calendar);
      setWorkingHours(DEFAULT_WORKING_HOURS);
    }
    if (colorsChanged) {
      saveBlockColors(colors);
      setSavedColors(colors);
    }
    setSaving(false);
    setJustSaved(true);
    if (savesCalendar) onCalendarSaved();
  };

  const discard = () => {
    setPreferences(savedPreferences);
    setColors(savedColors);
    setCalendar(savedCalendar);
    setWorkingHours(DEFAULT_WORKING_HOURS);
    setError('');
  };

  const status = dirty ? t('tutorAvailability.settings.unsaved') : justSaved && t('tutorAvailability.settings.saved');

  const google = (
    <div key="google" className={COLUMN}>
      <section className="flex flex-col gap-[var(--space-3)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">{t('calendarPicker.title')}</h2>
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
      <ColorFields value={colors} onChange={setColors} />
    </div>
  );
  const booking = (
    <div key="booking" className={COLUMN}>
      <SessionFields value={preferences} onChange={setPreferences} />
    </div>
  );

  return (
    <>
      <form onSubmit={save} noValidate>
        <div className="grid items-start gap-[var(--space-3)] lg:grid-cols-2">
          {publish ? [google, booking] : [booking, google]}
        </div>
        {/* Over the page only while there is something to save or to say. */}
        <div
          className={cn(
            'mt-[var(--space-3)] flex flex-wrap items-center justify-end gap-2 py-[var(--space-2)]',
            (savesCalendar || status || error) && 'sticky bottom-[calc(var(--bottom-nav-height)+var(--space-2))] z-[var(--z-sticky)] rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] px-[var(--space-3)] shadow-[var(--elev-2)] md:bottom-[var(--space-3)]',
          )}
        >
          {error && <p role="alert" className="w-full text-[length:var(--type-caption)] font-medium text-[var(--calico-danger-strong)]">{error}</p>}
          <p role="status" className="mr-auto text-[length:var(--type-body-sm)] font-semibold">{status}</p>
          {dirty && <Button type="button" variant="text" onClick={discard} disabled={saving}>{t('tutorAvailability.settings.discard')}</Button>}
          <Button type="submit" loading={saving} disabled={(!dirty && !savesCalendar) || (savesCalendar && calendar === null)}>
            {t(savesCalendar ? 'calendarPicker.save' : 'sessionPreferences.save')}
          </Button>
        </div>
      </form>

      {leavingTo && (
        <Dialog
          tone="tutor"
          title={t('tutorAvailability.settings.unsaved')}
          onClose={() => setLeavingTo(null)}
          footer={(
            <>
              <Button variant="danger" onClick={() => router.push(leavingTo)}>{t('tutorAvailability.settings.leave')}</Button>
              <Button onClick={() => setLeavingTo(null)}>{t('tutorAvailability.settings.stay')}</Button>
            </>
          )}
        >
          <p className="text-[length:var(--type-body-sm)]">{t('tutorAvailability.settings.leaveHint')}</p>
        </Dialog>
      )}
    </>
  );
}
