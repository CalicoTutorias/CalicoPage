'use client';

/**
 * The chat of a session in the admin detail: every message, open or closed,
 * with why each one was flagged (shared/sessions/chat-contact-detector.js) and
 * the button that marks the alerts as reviewed.
 */

import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import { CARD, CHIP, ERROR_BOX, HINT, INFO_BOX, INK, MUTED, TONE } from '../../eventos/_components/ui';

const NS = 'admin.sessions.detail.chat';
const DAY = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' };

const isPending = (m) => m.flags.length > 0 && !m.reviewedAt;

export default function ChatSection({ sessionId, onReviewed }) {
  const { t, formatDate, formatDateTime } = useI18n();
  const [chat, setChat] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(() => AdminService.getSessionChat(sessionId).then((res) => {
    setFailed(!res.success);
    if (res.success) setChat(res);
  }), [sessionId]);

  useEffect(() => { load(); }, [load]);

  const messages = chat?.messages ?? [];
  const pending = messages.some(isPending);

  const review = async () => {
    setSaving(true);
    setError(false);
    const res = await AdminService.reviewSessionChat(sessionId, messages.at(-1).createdAt);
    setSaving(false);
    if (!res.success) {
      setError(true);
      return;
    }
    setChat(res);
    // An alert that arrived meanwhile keeps the session on the list.
    if (!res.messages.some(isPending)) onReviewed?.(sessionId);
  };

  return (
    <section className={`${CARD} p-4 flex flex-col gap-2`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className={`text-sm font-semibold ${INK}`}>{t(`${NS}.title`)}</h3>
        <Button size="sm" variant="text" onClick={load}>
          <RefreshCw />
          {t(`${NS}.refresh`)}
        </Button>
      </div>

      {failed && <p role="alert" className={ERROR_BOX}>{t(`${NS}.error`)}</p>}
      {!failed && !chat && <p className={HINT} aria-busy="true">{t('common.loading')}</p>}
      {chat && messages.length === 0 && <p className={`text-xs ${MUTED}`}>{t(`${NS}.empty`)}</p>}

      {messages.length > 0 && (
        <>
          {pending && <p className={INFO_BOX}>{t(`${NS}.pending`)}</p>}
          <ul className="flex flex-col gap-2 max-h-96 overflow-y-auto" tabIndex={0} aria-label={t(`${NS}.title`)}>
            {messages.map((m) => (
              <li
                key={m.id}
                className={`rounded-[var(--radius-lg)] px-3 py-2 ${isPending(m) ? 'bg-[var(--calico-warning-soft)]' : 'bg-[var(--calico-slate-50)]'}`}
              >
                <p className={`text-xs flex flex-wrap items-center gap-2 ${MUTED}`}>
                  <span className={`font-semibold ${INK}`}>{m.senderName}</span>
                  {m.fromTutor && <span className={`${CHIP} ${TONE.info}`}>{t(`${NS}.tutor`)}</span>}
                  {formatDateTime(m.createdAt)}
                </p>
                <p className={`text-sm whitespace-pre-wrap break-words ${INK}`}>{m.body}</p>
                {m.flags.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1.5 mt-1">
                    {m.flags.map((flag) => (
                      <span key={flag} className={`${CHIP} ${m.reviewedAt ? TONE.neutral : TONE.danger}`}>{t(`${NS}.flags.${flag}`)}</span>
                    ))}
                    {m.reviewedAt && (
                      <span className={HINT}>
                        {m.reviewedBy ? t(`${NS}.reviewedBy`, { name: m.reviewedBy.name }) : t(`${NS}.reviewed`)}
                      </span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {error && <p role="alert" className={ERROR_BOX}>{t(`${NS}.reviewError`)}</p>}
          {pending && (
            <div>
              <Button size="sm" variant="primary" disabled={saving} onClick={review}>
                {saving ? <Loader2 className="animate-spin" /> : <CheckCheck />}
                {saving ? t(`${NS}.reviewing`) : t(`${NS}.review`)}
              </Button>
            </div>
          )}
          <p className={HINT}>{t(`${NS}.deletes`, { date: formatDate(chat.deletesAt, DAY) })}</p>
        </>
      )}
    </section>
  );
}
