/**
 * Chat of a tutoring session: when it is open, for how long it is kept and how
 * often each side hears about it. Pure and client-safe: the page and the API
 * read the same rules.
 *
 *  - Tutor and students write from the moment the session is confirmed until
 *    48 hours after it ends (the same window as reporting a no-show). After
 *    that they no longer see it.
 *  - Admins can always read it, and it is deleted 30 days after the session
 *    unless something in it is still waiting for them (chat repository).
 */

import { NO_SHOW_REPORT_HOURS } from './no-show';

export const CHAT_MESSAGE_MAX = 500;
export const CHAT_CLOSE_HOURS = NO_SHOW_REPORT_HOURS;
export const CHAT_RETENTION_DAYS = 30;
/** Newest messages sent to the page; older ones are left out. */
export const CHAT_PAGE_LIMIT = 200;

/** How often the page asks for new messages: close to the session, and otherwise. */
export const CHAT_POLL_MS = 4_000;
export const CHAT_POLL_IDLE_MS = 15_000;
/** Someone whose page asked within this time is reading: no email. Longer than the idle poll. */
export const CHAT_PRESENCE_SECONDS = 25;
export const CHAT_NOTIFY_COOLDOWN_MINUTES = 10;

/** One-tap messages; the text is `sessionChat.quick.<key>` in the sender's language. */
export const CHAT_QUICK_REPLIES = Object.freeze(['wait5', 'inCall', 'linkIssue']);

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const ACTIVE_WINDOW_MS = HOUR_MS;

export function chatClosesAt({ endTimestamp }) {
  return new Date(new Date(endTimestamp).getTime() + CHAT_CLOSE_HOURS * HOUR_MS);
}

export function isChatOpen(session, now = new Date()) {
  return ['Accepted', 'Completed'].includes(session?.status) && now <= chatClosesAt(session);
}

/** Milliseconds until the next check: often around the session or while people are writing. */
export function chatPollDelay({ startTimestamp, endTimestamp, lastMessageAt = null }, now = new Date()) {
  const at = now.getTime();
  const aroundSession = at >= new Date(startTimestamp).getTime() - ACTIVE_WINDOW_MS
    && at <= new Date(endTimestamp).getTime() + ACTIVE_WINDOW_MS;
  const writing = Boolean(lastMessageAt) && at - new Date(lastMessageAt).getTime() < 10 * MINUTE_MS;
  return aroundSession || writing ? CHAT_POLL_MS : CHAT_POLL_IDLE_MS;
}
