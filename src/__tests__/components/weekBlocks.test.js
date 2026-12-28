/** What the week of a tutor shows: free, booked and taken by Google. */

import { weekBlocks, weeklyManualHours } from '@/app/components/UnifiedAvailability/weekBlocks';

const TIME_ZONE = 'America/Bogota';
// The week of Sunday 6 September 2026; today is Tuesday 8.
const WEEK = new Date(2026, 8, 6);
const NOW = new Date('2026-09-08T15:00:00Z');

const own = { id: 'own', dayOfWeek: 3, startTime: '08:00:00', endTime: '14:00:00', recurring: true, source: 'manual' };
const synced = (id, date, day, startTime, endTime) => ({
  id, dayOfWeek: day, startTime, endTime, recurring: false, specificDate: `${date}T00:00:00.000Z`, source: 'calendar_sync',
});
const week = (props) => weekBlocks({
  blocks: [], sessions: [], weekStart: WEEK, busyMode: false, timeZone: TIME_ZONE, now: NOW, ...props,
}).map(({ kind, day, start, end, block }) => [kind, day, start / 60, end / 60, block?.id]);

it('without the busy mode every block is free, whatever its source, on its day or date', () => {
  expect(week({
    blocks: [own, synced('g', '2026-09-10', 4, '10:00:00', '12:00:00'), synced('later', '2026-09-17', 4, '10:00:00', '12:00:00')],
  })).toEqual([['free', 3, 8, 14, 'own'], ['free', 4, 10, 12, 'g']]);
});

it('a booking takes its hours from the free ones, in the time zone of the tutor', () => {
  const session = { id: 's', startTimestamp: '2026-09-09T14:00:00Z', endTimestamp: '2026-09-09T15:30:00Z' };
  expect(week({ blocks: [own], sessions: [{ ...session, status: 'Accepted' }] })).toEqual([
    ['free', 3, 8, 9, 'own'], ['free', 3, 10.5, 14, 'own'], ['booked', 3, 9, 10.5, undefined],
  ]);
  expect(week({ blocks: [own], sessions: [{ ...session, status: 'Canceled' }] })).toEqual([['free', 3, 8, 14, 'own']]);
});

it('in the busy mode, what is not published is taken by Google, and both lead to the hours of the tutor', () => {
  expect(week({
    busyMode: true,
    blocks: [own, synced('p1', '2026-09-09', 3, '08:00:00', '10:00:00'), synced('p2', '2026-09-09', 3, '12:00:00', '14:00:00')],
  })).toEqual([['busy', 3, 10, 12, 'own'], ['free', 3, 8, 10, 'own'], ['free', 3, 12, 14, 'own']]);
});

it('the days Google was not read for show the hours of the tutor as they are', () => {
  const everyDay = [1, 2, 5].map((dayOfWeek) => ({ ...own, id: `d${dayOfWeek}`, dayOfWeek }));
  expect(week({ busyMode: true, blocks: [...everyDay, synced('p', '2026-09-09', 3, '08:00:00', '10:00:00')] })).toEqual([
    ['free', 1, 8, 14, 'd1'], // yesterday
    ['busy', 2, 8, 14, 'd2'], // today, all taken
    ['free', 3, 8, 10, undefined], // published, and no longer among their hours
    ['free', 5, 8, 14, 'd5'], // after the last day published
  ]);
});

it('counts the weekly hours set by hand', () => {
  expect(weeklyManualHours([own, { ...own, endTime: '09:30:00' }, { ...own, recurring: false }, synced('g', '2026-09-09', 3, '08:00', '10:00')])).toBe(7.5);
});
