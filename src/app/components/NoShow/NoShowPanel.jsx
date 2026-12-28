'use client';

/**
 * "No llegó" card of the session detail (tutor and students, plan F7-A).
 *
 *  - Before the 15 minutes of waiting: when the report opens (only once the
 *    session has started).
 *  - While it can be reported: the button and a confirmation with a note.
 *  - Reported: that Calico is reviewing it; whoever was reported as missing
 *    gets a link to write to Calico.
 *  - Decided: what was decided, with the same link.
 *  - Otherwise nothing.
 *
 * What can be done comes from the server (session-no-show.service).
 */

import { useEffect, useId, useState } from 'react';
import { Loader2, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { NO_SHOW_NOTE_MAX } from '@/shared/sessions/no-show';
import { SessionNoShowService } from '../../services/core/SessionNoShowService';
import ContactCalicoLink from './ContactCalicoLink';

const NS = 'noShow';
const KNOWN_ERRORS = new Set([
  'TOO_EARLY', 'WINDOW_CLOSED', 'SESSION_NOT_REPORTABLE', 'SESSION_REVIEWED', 'TUTOR_ALREADY_PAID', 'ALREADY_REPORTED',
  'NOTE_TOO_LONG', 'RATE_LIMITED',
]);
const HOUR = { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' };
// setTimeout fires at once above 2^31 ms; no wait here is near that long.
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;

export default function NoShowPanel({ session, isTutor = false, onChanged }) {
  const { t, formatDateTime } = useI18n();
  const uid = useId();
  const [data, setData] = useState(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [started, setStarted] = useState(false);

  const sessionId = session?.id;
  const startTimestamp = session?.startTimestamp;

  useEffect(() => {
    if (!sessionId) return undefined;
    let active = true;
    SessionNoShowService.getForSession(sessionId).then((res) => {
      if (!active) return;
      setData(res.success ? res : null);
      setStarted(new Date(startTimestamp).getTime() <= Date.now());
    });
    return () => { active = false; };
  }, [sessionId, startTimestamp, version]);

  // The button appears on its own when the 15 minutes are over.
  const opensAt = data?.opensAt;
  useEffect(() => {
    if (!opensAt) return undefined;
    const wait = new Date(opensAt).getTime() - Date.now() + 1000;
    if (wait > MAX_WAIT_MS) return undefined;
    const timer = setTimeout(() => setVersion((v) => v + 1), Math.max(1000, wait));
    return () => clearTimeout(timer);
  }, [opensAt]);

  if (!data) return null;
  const { report, canReport, role, fromPackage } = data;
  const waiting = Boolean(opensAt) && started;
  if (!report && !canReport && !waiting && !error) return null;

  const side = isTutor ? 'tutor' : 'student';
  const meMissing = report && report.absentParty === (isTutor ? 'Tutor' : 'Student');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await SessionNoShowService.report(sessionId, note.trim());
    setBusy(false);
    if (res.success) {
      setOpen(false);
      onChanged?.();
    } else {
      setError(t(`${NS}.errors.${KNOWN_ERRORS.has(res.code) ? res.code : 'GENERIC'}`));
    }
    setVersion((v) => v + 1);
  };

  let reportText = null;
  if (report?.status === 'Reported') {
    reportText = t(`${NS}.reported.${report.mine ? 'mine' : meMissing ? 'me' : 'other'}`);
  } else if (report?.status === 'Dismissed') {
    reportText = t(`${NS}.decided.dismissed`);
  } else if (report) {
    // On a prepaid package only a move (Reschedule) reads the same.
    const packageText = fromPackage && report.resolution !== 'Reschedule';
    reportText = t(`${NS}.decided.${report.resolution}.${packageText ? 'package.' : ''}${side}`);
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
        <UserX className="w-3.5 h-3.5" aria-hidden="true" />
        {t(`${NS}.title`)}
      </h3>

      {report && (
        <div className="space-y-2" role="status">
          <p className="text-sm text-gray-700">{reportText}</p>
          {(meMissing || report.status !== 'Reported') && <ContactCalicoLink sessionId={sessionId} />}
        </div>
      )}

      {!report && waiting && (
        <p className="text-sm text-gray-600">
          {t(`${NS}.wait.${side}`, { time: formatDateTime(opensAt, HOUR) })}
        </p>
      )}

      {!report && canReport && !open && (
        <div className="space-y-2">
          <p className="text-sm text-gray-600">{t(`${NS}.intro.${role === 'tutor' ? 'tutor' : 'student'}`)}</p>
          <Button variant="secondary" onClick={() => { setError(null); setOpen(true); }}>
            <UserX aria-hidden="true" />
            {t(`${NS}.open.${side}`)}
          </Button>
        </div>
      )}

      {!report && canReport && open && (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-sm text-gray-700">{t(`${NS}.confirm.${side}`)}</p>
          <label htmlFor={`${uid}-note`} className="flex flex-col gap-1 text-xs font-semibold text-gray-500">
            {t(`${NS}.noteLabel`)}
            <textarea
              id={`${uid}-note`}
              rows={2}
              maxLength={NO_SHOW_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t(`${NS}.notePlaceholder`)}
              disabled={busy}
              className="rounded-[var(--control-radius)] border border-[var(--calico-slate-200)] bg-white px-3 py-2 text-sm font-normal text-gray-900 resize-y focus:outline-none focus:ring-2 focus:ring-[var(--calico-orange-soft)] focus:border-[var(--calico-orange)] disabled:opacity-50"
            />
          </label>
          <div className="flex flex-col-reverse sm:flex-row gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              {t(`${NS}.cancel`)}
            </Button>
            <Button type="submit" variant="primary" tone={isTutor ? 'tutor' : 'student'} className="flex-1" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserX aria-hidden="true" />}
              {busy ? t(`${NS}.sending`) : t(`${NS}.send`)}
            </Button>
          </div>
        </form>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-[var(--calico-danger-strong)]">{error}</p>}
    </div>
  );
}
