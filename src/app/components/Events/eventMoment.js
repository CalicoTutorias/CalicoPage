/**
 * An event read as one more session of a list: where it stands right now and
 * which of its days counts. Pure, so the list and the card agree.
 */

import { multiDaySessions } from '@/shared/utils/event-format';

const JOIN_EARLY_MS = 15 * 60_000;
const time = (value) => new Date(value).getTime();

/**
 * The day to show of an event: the only one, or in a repaso of several days
 * the first that has not ended (the last one once all are over).
 * @returns {{ start: string, end: string, n: number, total: number }}
 */
export function eventMoment(event, now = new Date()) {
  const days = multiDaySessions(event) ?? [event];
  const next = days.findIndex((day) => now.getTime() < time(day.endsAt));
  const index = next === -1 ? days.length - 1 : next;
  return { start: days[index].startsAt, end: days[index].endsAt, n: index + 1, total: days.length };
}

/**
 * 'canceled' | 'registrationCanceled' | 'rejected' | 'ended' | 'pending' | 'live' | 'scheduled'.
 * `registration` is the student's; a tutor has none.
 */
export function eventPhase(event, registration, now = new Date()) {
  if (event.status === 'Canceled') return 'canceled';
  if (registration?.status === 'Canceled') return 'registrationCanceled';
  if (registration?.status === 'Rejected') return 'rejected';
  if (now.getTime() >= time(event.endsAt)) return 'ended';
  if (registration?.status === 'PendingApproval') return 'pending';
  const { start } = eventMoment(event, now);
  return !event.timeTbc && now.getTime() >= time(start) ? 'live' : 'scheduled';
}

/** The tab of "Mis sesiones" an event belongs to. */
export function eventTab(event, registration, now = new Date()) {
  const phase = eventPhase(event, registration, now);
  if (['canceled', 'registrationCanceled', 'rejected'].includes(phase)) return 'canceled';
  return phase === 'ended' ? 'past' : 'upcoming';
}

/** The meeting button shows from 15 minutes before the day starts until it ends. */
export function canJoinEvent(event, now = new Date()) {
  const { start, end } = eventMoment(event, now);
  return now.getTime() >= time(start) - JOIN_EARLY_MS && now.getTime() < time(end);
}
