'use client';

/**
 * Chat card of the session detail (tutor and students).
 *
 *  - Asks for new messages every 4 s around the session or while people write,
 *    every 15 s otherwise, and never while the tab is hidden.
 *  - Leaving the tab tells the server, so whoever went to the Meet is told by
 *    email right away.
 *  - A message with a contact, an outside link or a payment shows a warning
 *    first; it can still be sent (and the admins are alerted).
 *  - Nothing is rendered while it cannot be used (closed, or nobody to talk to).
 *
 * `#chat` in the URL (emails and notifications) scrolls here.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { detectContact } from '@/shared/sessions/chat-contact-detector';
import { CHAT_MESSAGE_MAX, CHAT_QUICK_REPLIES, chatPollDelay } from '@/shared/sessions/session-chat';
import { SessionChatService } from '../../services/core/SessionChatService';

const NS = 'sessionChat';
const KNOWN_ERRORS = new Set(['CHAT_CLOSED', 'MESSAGE_TOO_LONG', 'RATE_LIMITED']);
const BOGOTA = 'America/Bogota';
const WHEN = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: BOGOTA };
/** This close to the end, the list follows new messages; further up, it stays put. */
const STICK_TO_END_PX = 80;

/** What the server says plus the messages of mine it had not seen when it answered. */
function mergeMessages(current, incoming) {
  const last = incoming.at(-1)?.createdAt ?? '';
  const known = new Set(incoming.map((m) => m.id));
  return [...incoming, ...current.filter((m) => m.mine && !known.has(m.id) && m.createdAt >= last)];
}

export default function SessionChatPanel({ session, isTutor = false }) {
  const { t, formatDateTime } = useI18n();
  const uid = useId();
  const cardRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const [chat, setChat] = useState(null); // { open, messages } once loaded
  const [draft, setDraft] = useState('');
  const [warned, setWarned] = useState(false); // the draft shares a contact and the sender must decide
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const { id: sessionId, startTimestamp, endTimestamp } = session;

  const refresh = useCallback(async () => {
    const res = await SessionChatService.getForSession(sessionId);
    // A failed check keeps what is on screen; the next one tries again.
    if (!res.success) return null;
    setChat((current) => ({ open: res.open, messages: mergeMessages(current?.messages ?? [], res.messages) }));
    return res;
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    let timer = null;
    // One loop at a time: hiding and showing the tab quickly must not leave two.
    let run = 0;

    const check = async (mine) => {
      const res = await refresh();
      if (!active || mine !== run || document.visibilityState !== 'visible' || res?.open === false) return;
      const lastMessageAt = res?.messages.at(-1)?.createdAt ?? null;
      timer = setTimeout(() => check(mine), chatPollDelay({ startTimestamp, endTimestamp, lastMessageAt }));
    };
    const start = () => { clearTimeout(timer); run += 1; check(run); };
    const stop = () => { clearTimeout(timer); run += 1; SessionChatService.leave(sessionId); };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [refresh, sessionId, startTimestamp, endTimestamp]);

  const open = Boolean(chat?.open);
  const messages = chat?.messages ?? [];
  const lastId = messages.at(-1)?.id;
  const lastIsMine = Boolean(messages.at(-1)?.mine);

  useEffect(() => {
    if (open && window.location.hash === '#chat') cardRef.current?.scrollIntoView?.({ block: 'start' });
  }, [open]);

  const firstRender = useRef(true);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !lastId) return;
    const newest = list.lastElementChild?.offsetHeight ?? 0;
    const fromEnd = list.scrollHeight - list.scrollTop - list.clientHeight - newest;
    if (firstRender.current || lastIsMine || fromEnd < STICK_TO_END_PX) list.scrollTop = list.scrollHeight;
    firstRender.current = false;
  }, [lastId, lastIsMine]);

  if (!open) return null;

  const deliver = async (text, { fromDraft }) => {
    setBusy(true);
    setError(null);
    const res = await SessionChatService.send(sessionId, text);
    setBusy(false);
    if (!res.success) {
      setError(t(`${NS}.errors.${KNOWN_ERRORS.has(res.code) ? res.code : 'GENERIC'}`));
      return;
    }
    if (fromDraft) {
      setDraft('');
      setWarned(false);
    }
    setChat((current) => (current.messages.some((m) => m.id === res.message.id)
      ? current
      : { ...current, messages: [...current.messages, res.message] }));
  };

  const submit = (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const mine = messages.filter((m) => m.mine).slice(-5).map((m) => m.body);
    if (!warned && detectContact(text, { previous: mine }).length > 0) {
      setWarned(true);
      return;
    }
    deliver(text, { fromDraft: true });
  };

  const onKeyDown = (e) => {
    // Enter sends; Shift+Enter breaks the line. With the warning open, only its buttons send.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!warned) submit(e);
  };

  const side = isTutor ? 'tutor' : 'student';
  const mineBubble = isTutor
    ? 'bg-[var(--calico-blue-tutor)] text-white'
    : 'bg-[var(--calico-orange-soft)] text-[var(--calico-ink)]';

  return (
    <section
      id="chat"
      ref={cardRef}
      aria-labelledby={`${uid}-title`}
      className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm scroll-mt-20"
    >
      <h3 id={`${uid}-title`} className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
        {t(`${NS}.title`)}
      </h3>

      {messages.length === 0 ? (
        <p className="text-sm text-gray-600 mb-3">{t(`${NS}.empty.${side}`)}</p>
      ) : (
        <ul
          ref={listRef}
          role="log"
          aria-label={t(`${NS}.log`)}
          tabIndex={0}
          className="flex flex-col gap-2 max-h-72 overflow-y-auto mb-3 pr-1"
        >
          {messages.map((m) => (
            <li key={m.id} className={`flex flex-col max-w-[85%] ${m.mine ? 'self-end items-end' : 'self-start items-start'}`}>
              <span className="text-xs text-gray-500 mb-0.5">
                {m.mine ? t(`${NS}.you`) : m.senderName} · {formatDateTime(m.createdAt, WHEN)}
              </span>
              <span className={`rounded-[var(--radius-lg)] px-3 py-2 text-sm whitespace-pre-wrap break-words max-w-full ${m.mine ? mineBubble : 'bg-[var(--calico-slate-100)] text-[var(--calico-ink)]'}`}>
                {m.body}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div role="group" aria-label={t(`${NS}.quickLabel`)} className="flex flex-wrap gap-1.5 mb-3">
        {CHAT_QUICK_REPLIES.map((key) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant="secondary"
            className="rounded-full"
            disabled={busy}
            onClick={() => deliver(t(`${NS}.quick.${key}`), { fromDraft: false })}
          >
            {t(`${NS}.quick.${key}`)}
          </Button>
        ))}
      </div>

      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="flex items-end gap-2">
          <label htmlFor={`${uid}-draft`} className="sr-only">{t(`${NS}.inputLabel`)}</label>
          <textarea
            id={`${uid}-draft`}
            ref={inputRef}
            rows={2}
            maxLength={CHAT_MESSAGE_MAX}
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setWarned(false); setError(null); }}
            onKeyDown={onKeyDown}
            placeholder={t(`${NS}.placeholder`)}
            className="flex-1 min-w-0 rounded-[var(--control-radius)] border border-[var(--calico-slate-200)] bg-white px-3 py-2 text-base sm:text-sm text-gray-900 resize-none focus:outline-none focus:ring-2 focus:ring-[var(--calico-orange-soft)] focus:border-[var(--calico-orange)]"
          />
          {!warned && (
            <Button type="submit" variant="primary" tone={isTutor ? 'tutor' : 'student'} disabled={busy || !draft.trim()}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              {busy ? t(`${NS}.sending`) : t(`${NS}.send`)}
            </Button>
          )}
        </div>

        {warned && (
          <div role="alert" className="rounded-[var(--radius-lg)] bg-[var(--calico-warning-soft)] text-[var(--calico-warning-text)] p-3 flex flex-col gap-2">
            <p className="text-sm font-semibold flex items-start gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              {t(`${NS}.warning.title`)}
            </p>
            <p className="text-xs">{t(`${NS}.warning.body`)}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="primary" tone={isTutor ? 'tutor' : 'student'} onClick={() => { setWarned(false); inputRef.current?.focus(); }}>
                {t(`${NS}.warning.edit`)}
              </Button>
              <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                {busy ? t(`${NS}.sending`) : t(`${NS}.warning.sendAnyway`)}
              </Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-[var(--calico-danger-strong)]">{error}</p>}
      </form>

      <p className="text-xs text-gray-500 mt-3">{t(`${NS}.emailHint`)} {t(`${NS}.notice`)}</p>
    </section>
  );
}
