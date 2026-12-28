/**
 * What the week of a tutor shows, by day: the hours that are free, the ones
 * already booked and the ones Google takes. Pure: no React and no requests.
 */

import {
  AVAILABILITY_SOURCE_CALENDAR_SYNC,
  AVAILABILITY_SOURCE_MANUAL,
  blockAppliesToDate,
  getBlockSource,
  specificDateToIso,
} from '@/shared/availability/bookable-blocks';

const DAY_MINUTES = 24 * 60;
const BOOKED_STATUSES = new Set(['Pending', 'Accepted', 'Completed']);

/** "YYYY-MM-DD" of a Date, as the browser shows it. */
export function toLocalIso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Minutes since midnight of a block's hour: "08:30:00" or the 1970 date the API may send. */
export function timeToMinutes(value) {
  const [, h, m] = /(?:^|T)(\d{1,2}):(\d{2})/.exec(value instanceof Date ? value.toISOString() : String(value)) ?? [0, 0, 0];
  return Number(h) * 60 + Number(m);
}

/** Day and minutes of an instant in a time zone: sessions are instants, blocks are hours of the tutor. */
export function zonedTime(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return { iso: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** What is left of an interval without the others. */
function without(interval, others) {
  return others.reduce((left, other) => left.flatMap(({ start, end }) => (
    other.end <= start || other.start >= end
      ? [{ start, end }]
      : [{ start, end: other.start }, { start: other.end, end }].filter((piece) => piece.end > piece.start)
  )), [{ start: interval.start, end: interval.end }]);
}

const withHours = (block) => ({ block, start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime) });

/** Hours a week in the tutor's own weekly blocks, not counting Google's. */
export function weeklyManualHours(blocks) {
  const total = blocks
    .filter((block) => getBlockSource(block) === AVAILABILITY_SOURCE_MANUAL && block.recurring !== false)
    .map(withHours)
    .reduce((sum, { start, end }) => sum + end - start, 0);
  return Math.round(total / 6) / 10;
}

/**
 * When events mean "busy", the tutor's own blocks are the hours they could
 * teach and the synced ones what is left of them: the difference is Google's.
 * It is only known for the days already read, from today to the last one
 * published; on the others the tutor's hours are shown as they are.
 */
function busyModePieces(own, published, wasRead) {
  if (!wasRead) return own.map((item) => ({ ...item, kind: 'free' }));
  return [
    ...own.flatMap((item) => {
      const taken = without(item, published);
      return [
        ...taken.map((piece) => ({ ...piece, block: item.block, kind: 'busy' })),
        ...without(item, taken).map((piece) => ({ ...piece, block: item.block, kind: 'free' })),
      ];
    }),
    // Still published although the tutor's hours changed: a sync that failed.
    ...published.flatMap((item) => without(item, own).map((piece) => ({ ...piece, block: null, kind: 'free' }))),
  ];
}

/**
 * @param {{
 *   blocks: object[], sessions: object[], weekStart: Date, busyMode: boolean,
 *   timeZone: string, now?: Date,
 * }} input
 * @returns {Array<{ key: string, day: number, start: number, end: number,
 *   kind: 'free'|'busy'|'booked', block?: object|null, session?: object }>}
 *   `block` is the one to edit: a piece may be only a part of it.
 */
export function weekBlocks({ blocks, sessions, weekStart, busyMode, timeZone, now = new Date() }) {
  const today = zonedTime(now, timeZone).iso;
  const isSynced = (block) => getBlockSource(block) === AVAILABILITY_SOURCE_CALENDAR_SYNC;
  const lastRead = blocks.filter(isSynced).map((block) => specificDateToIso(block.specificDate) ?? '').sort().at(-1);

  const booked = sessions.filter((session) => BOOKED_STATUSES.has(session.status)).map((session) => {
    const start = zonedTime(session.startTimestamp, timeZone);
    const end = zonedTime(session.endTimestamp, timeZone);
    return { session, iso: start.iso, start: start.minutes, end: end.iso === start.iso ? end.minutes : DAY_MINUTES };
  });

  return Array.from({ length: 7 }, (_, day) => {
    const iso = toLocalIso(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + day));
    const ofDay = blocks.filter((block) => blockAppliesToDate(block, iso, day));
    const sessionsOfDay = booked.filter((item) => item.iso === iso);
    const pieces = busyMode
      ? busyModePieces(
        ofDay.filter((block) => !isSynced(block)).map(withHours),
        ofDay.filter(isSynced).map(withHours),
        iso >= today && (!lastRead || iso <= lastRead),
      )
      : ofDay.map((block) => ({ ...withHours(block), kind: 'free' }));

    return [
      ...pieces.flatMap((piece) => without(piece, sessionsOfDay).map((hours) => ({
        ...piece, ...hours, day, key: `${piece.kind}:${piece.block?.id ?? 'published'}:${day}:${hours.start}`,
      }))),
      ...sessionsOfDay.map(({ session, start, end }) => ({
        kind: 'booked', session, day, start, end, key: `booked:${session.id}`,
      })),
    ];
  }).flat();
}
