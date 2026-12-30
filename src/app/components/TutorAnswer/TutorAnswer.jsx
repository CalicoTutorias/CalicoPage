'use client';

import { useId, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import { TUTOR_ANSWERS, TUTOR_REASON_MAX } from '@/shared/sessions/tutor-confirmation';

const NS = 'tutorAnswer';
/** Codes of the server with a text of their own. */
const KNOWN_ERRORS = ['ALREADY_ANSWERED', 'RESPONSE_EXPIRED', 'SESSION_STARTED', 'RATE_LIMITED'];

/**
 * The tutor confirms or declines a paid session: the same two actions in the
 * session detail and on the page the email opens. Declining asks once more,
 * with room for a reason the student will read.
 *
 * @param {object} props
 * @param {(answer: { answer: 'confirm'|'decline', reason: string }) => Promise<string|null>} props.onAnswer
 *   resolves with the code of the error, or null when it was answered
 * @param {string|null} [props.respondBy]   until when the tutor can answer
 * @param {boolean} [props.startDeclining]   the email's "Denegar" opened the page
 */
export default function TutorAnswer({ onAnswer, respondBy = null, startDeclining = false }) {
  const { t, formatDateTime } = useI18n();
  const reasonId = useId();
  const [declining, setDeclining] = useState(startDeclining);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null); // 'confirm' | 'decline'
  const [errorCode, setErrorCode] = useState(null);

  const send = async (answer) => {
    setBusy(answer);
    setErrorCode(null);
    const code = await onAnswer({ answer, reason: answer === TUTOR_ANSWERS.DECLINE ? reason.trim() : '' });
    setErrorCode(code);
    setBusy(null);
  };

  const error = errorCode && (
    <Notice kind="error">{t(`${NS}.errors.${KNOWN_ERRORS.includes(errorCode) ? errorCode : 'generic'}`)}</Notice>
  );

  const limit = respondBy && (
    <Notice title={t(`${NS}.respondBy`, {
      when: formatDateTime(respondBy, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }),
    })}
    >
      {t(`${NS}.respondByWhy`)}
    </Notice>
  );

  if (declining) {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        {limit}
        {error}
        <div>
          <label htmlFor={reasonId} className="block text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]">
            {t(`${NS}.reasonLabel`)}
          </label>
          <p id={`${reasonId}-hint`} className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{t(`${NS}.reasonHint`)}</p>
          <textarea
            id={reasonId}
            aria-describedby={`${reasonId}-hint`}
            rows={3}
            maxLength={TUTOR_REASON_MAX}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t(`${NS}.reasonPlaceholder`)}
            className="mt-1 w-full resize-y rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] bg-[var(--card)] px-3 py-2 text-[length:var(--type-body-sm)] text-[var(--calico-ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)]"
          />
        </div>
        <Button variant="danger" className="w-full" loading={busy === 'decline'} onClick={() => send(TUTOR_ANSWERS.DECLINE)}>
          <XCircle aria-hidden="true" />
          {t(`${NS}.declineConfirm`)}
        </Button>
        <Button variant="text" className="w-full" disabled={Boolean(busy)} onClick={() => { setDeclining(false); setErrorCode(null); }}>
          {t(`${NS}.back`)}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      {limit}
      {error}
      <Button className="w-full" loading={busy === 'confirm'} onClick={() => send(TUTOR_ANSWERS.CONFIRM)}>
        <CheckCircle2 aria-hidden="true" />
        {t(`${NS}.confirm`)}
      </Button>
      <Button variant="danger" className="w-full" disabled={Boolean(busy)} onClick={() => { setDeclining(true); setErrorCode(null); }}>
        <XCircle aria-hidden="true" />
        {t(`${NS}.decline`)}
      </Button>
    </div>
  );
}
