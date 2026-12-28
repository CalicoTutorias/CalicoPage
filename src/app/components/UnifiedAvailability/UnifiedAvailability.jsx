'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, Plus, RefreshCw, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { WeekCalendar, minutesToHHMM, startOfWeekSunday } from '@/components/ui/week-calendar';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import { useI18n } from '@/lib/i18n';
import {
  AVAILABILITY_SOURCE_CALENDAR_SYNC,
  CALENDAR_SYNC_MODE_BUSY,
  getBlockSource,
  isBusySyncMode,
  syncCalendarIdsOf,
} from '@/shared/availability/bookable-blocks';
import { maxHoursPerDayOf, maxSessionMinutesOf } from '@/shared/sessions/session-duration';
import { useAuth } from '../../context/SecureAuthContext';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import { TutoringSessionService } from '../../services/core/TutoringSessionService';
import CalendarService from '../../services/integrations/CalendarService';
import AddAvailabilityModal from '../AddAvailabilityModal/AddAvailabilityModal';
import SessionDetailView from '../SessionDetailView/SessionDetailView';
import Dialog from './Dialog';
import SettingsPanel from './SettingsPanel';
import { BLOCK_COLORS_EVENT, readBlockColors } from './blockColors';
import { timeToMinutes, toLocalIso, weekBlocks, weeklyManualHours } from './weekBlocks';
import './UnifiedAvailability.css';

const DEFAULT_TIMEZONE = 'America/Bogota';
const HELP_STEPS = [1, 2, 3];
const RECONNECT = 'reauth_required';

/** 90 → "1 h 30", never broken in two lines */
const durationLabel = (minutes) => `${Math.floor(minutes / 60)}\u00a0h${minutes % 60 ? `\u00a0${minutes % 60}` : ''}`;
const hoursOf = ({ start, end }) => `${minutesToHHMM(start)}–${minutesToHHMM(end)}`;

/**
 * Disponibilidad: the week of the tutor in one calendar. Their hours are
 * created, changed and removed on it; the bookings and what Google takes are
 * there too. Everything that is set once lives in "Configurar" (SettingsPanel).
 */
export default function UnifiedAvailability() {
  const { user } = useAuth();
  const { t, locale } = useI18n();
  const [date, setDate] = useState(() => new Date());
  const [data, setData] = useState(null); // { blocks, connection, schedule, sessions }
  const [loadFailed, setLoadFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null); // { kind, text }
  const [colors, setColors] = useState({ recurring: '', onetime: '' });
  // The one window open: { type: 'settings', publish? } | { type: 'help' }
  // | { type: 'new', initial } | { type: 'edit', block } | { type: 'google', block } | { type: 'session', session }
  const [open, setOpen] = useState(null);
  const close = useCallback(() => setOpen(null), []);

  const tutorKey = user?.uid || user?.id || user?.email || null;

  useEffect(() => {
    const refresh = () => setColors(readBlockColors());
    refresh();
    window.addEventListener(BLOCK_COLORS_EVENT, refresh);
    return () => window.removeEventListener(BLOCK_COLORS_EVENT, refresh);
  }, []);

  /** The page stays in place meanwhile: the tutor keeps the week and the hour they were at. */
  const load = useCallback(async () => {
    try {
      const [{ blocks, connected, connectionStatus }, schedule, sessions] = await Promise.all([
        AvailabilityService.getAvailabilityWithFallback(tutorKey),
        CalendarService.getSchedule(),
        TutoringSessionService.getTutorSessions(),
      ]);
      const loaded = { blocks, sessions, schedule, connected, connectionStatus };
      setData(loaded);
      setLoadFailed(false);
      return loaded;
    } catch (error) {
      console.error('Error loading the availability:', error);
      setLoadFailed(true);
      return null;
    }
  }, [tutorKey]);

  /** Only with Google connected: whoever calls it checks. */
  const sync = async () => {
    setSyncing(true);
    setSyncResult(null);
    const result = await AvailabilityService.intelligentSync()
      .catch((error) => ({ success: false, error: error.message }));
    const say = (kind, key, vars) => setSyncResult({ kind, text: t(`tutorAvailability.${key}`, vars) });

    if (!result.success) {
      if (result.code === 'CALENDAR_READ_FAILED') say('error', 'syncReadFailed');
      else setSyncResult({ kind: 'error', text: `${t('tutorAvailability.syncFailed')}: ${result.error}` });
    } else if (result.mode !== CALENDAR_SYNC_MODE_BUSY) {
      say('help', 'syncSuccess', { added: result.synced, removed: result.removed });
    } else if (result.warning === 'NO_BASE_BLOCKS') say('warning', 'syncBusyNoBase');
    else if (result.total > 0) say('help', 'syncBusySuccess');
    else say('warning', 'syncBusyAllTaken');

    // Also when it failed: it must not hide the change made just before.
    await load();
    setSyncing(false);
  };
  const latest = useRef({ load, sync }); // for the effect below
  useEffect(() => { latest.current = { load, sync }; });
  const backFromGoogleRef = useRef(false);

  useEffect(() => {
    if (!tutorKey) return undefined;

    // Back from Google's consent screen (/api/calendar/callback). The mark is
    // removed so that reloading the page does not count as connecting again.
    const url = new URL(window.location.href);
    if (url.searchParams.get('calendar_connected') === 'true') {
      backFromGoogleRef.current = true;
      url.searchParams.delete('calendar_connected');
      window.history.replaceState(null, '', url);
    }

    const reload = () => latest.current.load();
    reload().then((loaded) => {
      if (!loaded || !backFromGoogleRef.current) return;
      backFromGoogleRef.current = false;
      if (!loaded.connected) return;
      // Connecting is enough: publish with what they had chosen, or ask it now
      // (saving the panel syncs too).
      if (syncCalendarIdsOf(loaded.schedule).length > 0) latest.current.sync();
      else setOpen({ type: 'settings', publish: true });
    });

    // Disconnected from the panel.
    window.addEventListener('calendar-status-update', reload);
    return () => window.removeEventListener('calendar-status-update', reload);
  }, [tutorKey]);

  const { blocks = [], sessions = [], schedule = null, connected = false, connectionStatus } = data ?? {};
  const busyMode = isBusySyncMode(schedule);
  const hasCalendars = syncCalendarIdsOf(schedule).length > 0;

  /**
   * After creating, changing or removing hours. When events mean "busy" they
   * are only the base: what students see has to be computed again.
   */
  const onBlocksChanged = () => (busyMode && connected ? sync() : load());

  const onSettingsSaved = ({ preferences, calendar }) => {
    setData((previous) => ({
      ...previous,
      schedule: {
        ...previous.schedule,
        ...preferences,
        ...(calendar && { calendarSyncIds: calendar.ids, calendarSyncMode: calendar.mode }),
      },
    }));
    if (calendar) sync();
  };

  /** Without a choice Google's main calendar would be read as it comes: ask first. */
  const onSyncPressed = () => (hasCalendars ? sync() : setOpen({ type: 'settings', publish: true }));

  const addHours = (day, range) => {
    const first = startOfWeekSunday(date);
    setOpen({
      type: 'new',
      initial: {
        dayOfWeek: day,
        date: toLocalIso(new Date(first.getFullYear(), first.getMonth(), first.getDate() + day)),
        ...(range && { startTime: minutesToHHMM(range.start), endTime: minutesToHHMM(range.end) }),
      },
    });
  };

  const timeZone = schedule?.timezone || DEFAULT_TIMEZONE;
  const pieces = useMemo(
    () => (data ? weekBlocks({
      blocks: data.blocks,
      sessions: data.sessions,
      weekStart: startOfWeekSunday(date),
      busyMode: isBusySyncMode(data.schedule),
      timeZone,
    }) : []),
    [data, date, timeZone],
  );

  const calendarBlocks = pieces.map(({ key, day, start, end, kind, block, session }) => {
    const hours = { key, day, start, end };
    if (kind === 'booked') {
      const pending = session.status === 'Pending';
      const label = session.course?.name ?? t('tutorAvailability.defaultSessionTitle');
      const badge = pending ? t('tutorAvailability.pending') : null;
      return {
        ...hours, kind, label, badge,
        name: [t('tutorAvailability.legendBooked'), hoursOf(hours), label, badge].filter(Boolean).join(', '),
        onOpen: () => setOpen({ type: 'session', session }),
      };
    }
    if (kind === 'busy' || !block) {
      return {
        ...hours,
        kind,
        label: kind === 'busy' ? t('tutorAvailability.busyLabel') : '',
        name: [t(kind === 'busy' ? 'tutorAvailability.legendBusy' : 'tutorAvailability.legendFree'), hoursOf(hours)].join(', '),
        onOpen: () => setOpen({ type: 'google', kind, block }),
      };
    }
    const once = block.recurring === false;
    const badge = [
      once && t('tutorAvailability.onceBlockBadge'),
      getBlockSource(block) === AVAILABILITY_SOURCE_CALENDAR_SYNC && 'Google',
    ].filter(Boolean).join(' · ');
    const label = block.label?.trim() ?? '';
    return {
      ...hours, kind: once ? 'free-once' : 'free', label, badge,
      name: [t('tutorAvailability.legendFree'), hoursOf(hours), label, badge].filter(Boolean).join(', '),
      onOpen: () => setOpen({ type: 'edit', block }),
    };
  });

  /** Where the hours being edited come from, when it matters. */
  const editNote = (block) => {
    if (getBlockSource(block) === AVAILABILITY_SOURCE_CALENDAR_SYNC) return t('tutorAvailability.syncedNote');
    if (!busyMode) return null;
    return t('tutorAvailability.baseNote', {
      hours: hoursOf({ start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime) }),
    });
  };

  if (!data) {
    if (loadFailed) {
      return (
        <div className="mx-auto w-full max-w-[var(--app-shell-max-width)] px-[var(--space-3)] py-[var(--space-4)]">
          <Notice kind="error" action={<Button size="sm" onClick={load}>{t('common.retry')}</Button>}>
            {t('tutorAvailability.loadError')}
          </Notice>
        </div>
      );
    }
    return <div className="grid min-h-[60vh] place-items-center"><YarnLoader label={t('tutorAvailability.loading')} tone="tutor" /></div>;
  }

  const syncedCount = blocks.filter((block) => getBlockSource(block) === AVAILABILITY_SOURCE_CALENDAR_SYNC).length;
  const ownCount = blocks.length - syncedCount;
  const openSettings = (publish = false) => setOpen({ type: 'settings', publish });

  /** One at a time, the most pressing first. */
  const notice = (() => {
    const text = (key) => t(`tutorAvailability.${key}`);
    if (syncing) return null;
    if (loadFailed) {
      return { kind: 'error', text: text('loadError'), action: <Button size="sm" onClick={load}>{t('common.retry')}</Button> };
    }
    if (syncResult) {
      const failed = syncResult.kind === 'warning';
      return {
        ...syncResult,
        onDismiss: () => setSyncResult(null),
        action: failed && <Button size="sm" variant="secondary" onClick={() => openSettings(ownCount === 0)}>{text('settings.open')}</Button>,
      };
    }
    if (connectionStatus === RECONNECT || (busyMode && connectionStatus === 'not_connected')) {
      return {
        kind: 'warning', text: text('reconnectHint'),
        action: <Button size="sm" variant="secondary" onClick={() => openSettings()}>{text('reconnect')}</Button>,
      };
    }
    if (connected && busyMode && ownCount === 0) {
      return { kind: 'warning', text: text('busyModeNoBaseHint'), action: <Button size="sm" variant="secondary" onClick={() => openSettings(true)}>{text('busyModeNoBaseCta')}</Button> };
    }
    if (connected && busyMode && syncedCount === 0) {
      return { kind: 'warning', text: text('busyModeNeedsSyncHint') };
    }
    if (blocks.length > 0) return null;
    return connected
      ? { text: text('calendarConnectedNoBlocks'), action: <Button size="sm" variant="secondary" onClick={() => openSettings(true)}>{text('settings.open')}</Button> }
      : { text: text('emptyHint') };
  })();

  const state = [
    t(`tutorAvailability.${connected ? 'stateConnected' : connectionStatus === RECONNECT ? 'stateExpired' : 'stateNotConnected'}`),
    t('tutorAvailability.stateDuration', { duration: durationLabel(maxSessionMinutesOf(schedule)) }),
    t('tutorAvailability.stateHours', { count: maxHoursPerDayOf(schedule) }),
  ].join(' · ');

  const colorVars = {
    ...(colors.recurring && { '--calico-block-recurring': colors.recurring }),
    ...(colors.onetime && { '--calico-block-onetime': colors.onetime }),
  };

  return (
    <div
      className="availability-page mx-auto flex w-full max-w-[var(--app-shell-max-width)] flex-col px-[var(--space-3)] py-[var(--space-3)] md:px-[var(--space-4)]"
      style={colorVars}
    >
      <PageHeader
        className="mb-[var(--space-2)]"
        title={t('tutorAvailability.title')}
        action={(
          <Button variant="secondary" onClick={() => openSettings()}>
            <Settings aria-hidden="true" />
            {t('tutorAvailability.settings.open')}
          </Button>
        )}
      >
        <div className="flex flex-wrap items-center gap-x-[var(--space-2)] gap-y-1">
          <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{state}</p>
          {connected && (
            <Button variant="text" size="sm" loading={syncing} onClick={onSyncPressed} title={t('tutorAvailability.syncCalendarTitle')}>
              <RefreshCw aria-hidden="true" />
              {t('tutorAvailability.syncCalendar')}
            </Button>
          )}
          <Button variant="text" size="sm" onClick={() => setOpen({ type: 'help' })}>
            <HelpCircle aria-hidden="true" />
            {t('calendarHelp.triggerLabel')}
          </Button>
        </div>
      </PageHeader>

      {notice && (
        <Notice className="mb-[var(--space-2)]" kind={notice.kind} action={notice.action} onDismiss={notice.onDismiss}>
          {notice.text}
        </Notice>
      )}

      <WeekCalendar
        date={date}
        onDateChange={setDate}
        locale={locale}
        blocks={calendarBlocks}
        onAdd={addHours}
        legend={[
          { kind: 'free', label: t('tutorAvailability.legendFree') },
          { kind: 'booked', label: t('tutorAvailability.legendBooked') },
          ...(busyMode ? [{ kind: 'busy', label: t('tutorAvailability.legendBusy') }] : []),
        ]}
        action={(
          <Button onClick={() => addHours(date.getDay())}>
            <Plus aria-hidden="true" />
            {t('tutorAvailability.addSlot')}
          </Button>
        )}
        labels={{
          previousWeek: t('tutorAvailability.weekPrev'),
          nextWeek: t('tutorAvailability.weekNext'),
          today: t('tutorAvailability.weekToday'),
          add: t('tutorAvailability.addBlockForDay'),
        }}
      />

      {open?.type === 'settings' && (
        <SettingsPanel
          schedule={schedule}
          connected={connected}
          weeklyHours={weeklyManualHours(blocks)}
          publish={open.publish}
          onClose={close}
          onSaved={onSettingsSaved}
        />
      )}

      {(open?.type === 'new' || open?.type === 'edit') && (
        <AddAvailabilityModal
          initial={open.initial}
          block={open.block}
          note={open.block && editNote(open.block)}
          onClose={close}
          onChanged={onBlocksChanged}
        />
      )}

      {open?.type === 'google' && (
        <Dialog
          title={t(open.kind === 'busy' ? 'tutorAvailability.legendBusy' : 'tutorAvailability.legendFree')}
          onClose={close}
          footer={(
            <>
              {open.block && (
                <Button variant="text" onClick={() => setOpen({ type: 'edit', block: open.block })}>
                  {t('tutorAvailability.editMyHours')}
                </Button>
              )}
              <Button onClick={close}>{t('tutorAvailability.skippedDaysOk')}</Button>
            </>
          )}
        >
          <p className="text-[length:var(--type-body-sm)]">
            {t(open.kind === 'busy' ? 'tutorAvailability.busyExplained' : 'tutorAvailability.publishedExplained')}
          </p>
        </Dialog>
      )}

      {open?.type === 'help' && (
        <Dialog
          title={t('calendarHelp.triggerLabel')}
          onClose={close}
          footer={<Button onClick={close}>{t('tutorAvailability.skippedDaysOk')}</Button>}
        >
          <ol className="flex flex-col gap-[var(--space-3)] text-[length:var(--type-body-sm)]">
            {HELP_STEPS.map((step) => (
              <li key={step}>
                <p className="font-semibold">{t(`calendarHelp.step${step}Title`)}</p>
                <p className="text-[var(--calico-body-muted)]">{t(`calendarHelp.step${step}Body`)}</p>
              </li>
            ))}
          </ol>
        </Dialog>
      )}

      {open?.type === 'session' && (
        <SessionDetailView session={open.session} isModal onClose={() => { close(); load(); }} />
      )}
    </div>
  );
}
