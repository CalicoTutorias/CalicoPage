'use client';

/**
 * "No llegó" in the admin session detail (plan F7-A): the open report with the
 * four decisions and what each one does, the result of the last decision and
 * the reports already decided. The rule is in shared/sessions/no-show.js.
 */

import { useId, useState } from 'react';
import { Gavel, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import { NO_SHOW_COMMISSION_PCT, NO_SHOW_NOTE_MAX } from '@/shared/sessions/no-show';
import { bogotaLocalToUtc } from '@/shared/utils/event-format';
import { CARD, ERROR_BOX, HINT, INFO_BOX, INK, INPUT, LABEL, MUTED, SUCCESS_BOX } from '../../eventos/_components/ui';

const NS = 'admin.sessions.detail.noShow';
const ERRORS = new Set([
  'NO_OPEN_REPORT', 'TUTOR_ALREADY_PAID', 'SESSION_CHANGED', 'START_IN_PAST', 'SAME_TIME', 'SESSION_CONFLICT',
]);

/** The admin types Bogotá time, so the confirmation shows it back in Bogotá time. */
const WHEN = {
  year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota',
};

/** Decisions that move package hours instead of money when a prepaid package paid. */
const PACKAGE_TEXTS = new Set(['studentAbsent', 'tutorRefund']);

function toUtc(date, time) {
  if (!date || !time) return null;
  try {
    return bogotaLocalToUtc(`${date}T${time.slice(0, 5)}`);
  } catch {
    return null;
  }
}

function DecideForm({ session, report, onDecided }) {
  const { t, formatCurrency, formatDateTime } = useI18n();
  const uid = useId();
  const [outcome, setOutcome] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Money already transferred cannot be split or refunded from here.
  const outcomes = report.tutorAlreadyPaid ? ['dismiss'] : report.outcomes;
  const rescheduling = outcome === 'tutorReschedule';
  const start = rescheduling ? toUtc(date, time) : null;
  const ready = Boolean(outcome) && (!rescheduling || Boolean(start));
  const params = {
    tutor: session.tutor?.name || '—',
    amount: formatCurrency(report.studentAbsentTutorAmount, 'COP'),
    rate: NO_SHOW_COMMISSION_PCT,
    when: start ? formatDateTime(start, WHEN) : '',
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || !window.confirm(t(`${NS}.confirm.${outcome}${report.fromPackage && PACKAGE_TEXTS.has(outcome) ? 'Package' : ''}`, params))) return;
    setSubmitting(true);
    setError('');
    const res = await AdminService.decideNoShow(session.id, {
      outcome,
      ...(start ? { startTimestamp: start.toISOString() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    setSubmitting(false);
    if (!res.success) {
      const code = res.status === 429 ? 'RATE_LIMITED' : ERRORS.has(res.error) ? res.error : 'generic';
      setError(t(`${NS}.errors.${code}`));
      return;
    }
    onDecided({ ...res, outcome });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {report.tutorAlreadyPaid && <p className={INFO_BOX}>{t(`${NS}.alreadyPaid`)}</p>}
      <fieldset className="flex flex-col gap-2 min-w-0">
        <legend className={`${LABEL} mb-1`}>{t(`${NS}.question`)}</legend>
        {outcomes.map((key) => (
          <label key={key} htmlFor={`${uid}-${key}`} className="flex items-start gap-2">
            <input
              id={`${uid}-${key}`}
              type="radio"
              name={`${uid}-outcome`}
              value={key}
              checked={outcome === key}
              onChange={() => setOutcome(key)}
              className="mt-1 accent-[var(--calico-orange)]"
            />
            <span className={`text-sm ${INK}`}>
              {t(`${NS}.outcomes.${key}.label`)}
              <span className={`block ${HINT}`}>{t(`${NS}.outcomes.${key}.${report.fromPackage && PACKAGE_TEXTS.has(key) ? 'packageHint' : 'hint'}`, params)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {rescheduling && (
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1">
            <span className={LABEL}>{t(`${NS}.dateLabel`)}</span>
            <input type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>{t(`${NS}.timeLabel`)}</span>
            <input type="time" className={INPUT} value={time} onChange={(e) => setTime(e.target.value)} required />
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1">
        <span className={LABEL}>{t(`${NS}.noteLabel`)}</span>
        <textarea className={INPUT} rows={2} maxLength={NO_SHOW_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className={ERROR_BOX}>{error}</p>}
      <div>
        <Button type="submit" variant="primary" disabled={!ready || submitting}>
          {submitting ? <Loader2 className="animate-spin" /> : <Gavel />}
          {submitting ? t(`${NS}.submitting`) : t(`${NS}.submit`)}
        </Button>
      </div>
    </form>
  );
}

export default function NoShowSection({ session, outcome = null, onDecided }) {
  const { t, formatCurrency, formatDateTime } = useI18n();
  const open = session.noShow?.open ?? null;
  const decided = session.noShow?.decided ?? [];
  const fromPackage = Boolean(session.payments?.some((p) => p.prepaid));

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      <h3 className={`text-sm font-semibold ${INK}`}>{t(`${NS}.title`)}</h3>

      {outcome && (
        <div className="flex flex-col gap-1">
          <p className={SUCCESS_BOX}>{t(`${NS}.done.${outcome.outcome}${fromPackage && outcome.outcome === 'studentAbsent' ? 'Package' : ''}`)}</p>
          {outcome.calendar === 'failed' && <p className={ERROR_BOX}>{t(`${NS}.calendarFailed`)}</p>}
          {outcome.emailsFailed > 0 && <p className={ERROR_BOX}>{t(`${NS}.emailsFailed`, { count: outcome.emailsFailed })}</p>}
          {outcome.hoursReturned && <p className={INFO_BOX}>{t('admin.sessions.detail.hoursReturned')}</p>}
          {outcome.refundPending && <p className={INFO_BOX}>{t(`${NS}.refundPending`)}</p>}
        </div>
      )}

      {open && (
        <>
          <div className="flex flex-col gap-1">
            <p className={`text-sm ${INK}`}>
              {t(`${NS}.reported.${open.absentParty}`, { name: open.reportedBy || '—', date: formatDateTime(open.createdAt) })}
            </p>
            <p className={`text-xs break-words ${MUTED}`}>
              {open.note ? t(`${NS}.note`, { note: open.note }) : t(`${NS}.noNote`)}
            </p>
            <p className={HINT}>{t(`${NS}.frozen`)}</p>
          </div>
          <DecideForm key={open.id} session={session} report={open} onDecided={onDecided} />
        </>
      )}

      {decided.map((r) => (
        <div key={r.id} className="flex flex-col gap-0.5">
          <p className={`text-sm ${INK}`}>
            {t(r.status === 'Dismissed' ? `${NS}.history.Dismissed` : `${NS}.history.${r.resolution}${fromPackage && r.resolution !== 'Reschedule' ? 'Package' : ''}`)}
          </p>
          <p className={`text-xs ${MUTED}`}>
            {t(`${NS}.history.meta`, {
              start: formatDateTime(r.sessionStart), admin: r.decidedBy || '—', date: formatDateTime(r.decidedAt),
            })}
          </p>
          {r.penalty && (
            <p className={`text-xs ${MUTED}`}>
              {r.penalty.charged
                ? t(`${NS}.history.penaltyCharged`, { rate: NO_SHOW_COMMISSION_PCT, amount: formatCurrency(r.penalty.amount ?? 0, 'COP') })
                : t(`${NS}.history.penaltyPending`, { rate: NO_SHOW_COMMISSION_PCT })}
            </p>
          )}
          {r.decisionNote && <p className={`text-xs break-words ${MUTED}`}>{t(`${NS}.note`, { note: r.decisionNote })}</p>}
        </div>
      ))}
    </section>
  );
}
