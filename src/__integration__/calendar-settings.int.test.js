/**
 * @jest-environment node
 *
 * From the calendar window to a booking, on real Postgres: saving publishes the
 * schedule, two syncs at once never duplicate it, the daily job picks the right
 * tutors and an event added in Google after the last sync cannot be booked over.
 * Only Google is mocked.
 */
import prisma from '@/lib/prisma';
import { PUT as saveSettings } from '@/app/api/calendar/sync-settings/route';
import { POST as disconnect } from '@/app/api/calendar/disconnect/route';
import { syncAvailabilityFromCalendar } from '@/lib/services/availability.service';
import { findTutorIdsToSync } from '@/lib/repositories/availability.repository';
import { assertSlotBookable } from '@/lib/services/session.service';
import { saveFromOAuth } from '@/lib/services/calendar-credential.service';
import * as calendarService from '@/lib/services/calendar.service';
import { authHeaders, createCourse, createTutor, createUser, offerCourse } from './helpers/factory';

jest.mock('@/lib/services/calendar.service', () => ({
  listCalendars: jest.fn(), listEvents: jest.fn(), refreshAccessToken: jest.fn(), revokeToken: jest.fn(),
}));

const HOURS = { days: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00' };
const DAY = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const event = (start, end) => ({
  status: 'confirmed',
  start: { dateTime: `${DAY}T${start}:00-05:00` },
  end: { dateTime: `${DAY}T${end}:00-05:00` },
});
const slot = (tutor, course, start, end) => ({
  tutorId: tutor.id, courseId: course.id,
  startTimestamp: new Date(`${DAY}T${start}:00-05:00`), endTimestamp: new Date(`${DAY}T${end}:00-05:00`),
});

process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

async function createParties() {
  const [tutor, student, course] = await Promise.all([createTutor(), createUser(), createCourse()]);
  await offerCourse(tutor, course);
  return { tutor, student, course };
}

let events;
beforeEach(() => {
  events = { personal: [], recursos: [] };
  calendarService.listCalendars.mockResolvedValue([{ id: 'personal', summary: 'Personal', primary: true }, { id: 'recursos', summary: 'Recursos' }]);
  calendarService.listEvents.mockImplementation(async (_token, id) => events[id]);
});

async function connect(tutor) {
  await saveFromOAuth(tutor.id, { refresh_token: 'r', access_token: 'a', expiry_date: Date.now() + 3_600_000 });
}
const put = (tutor, body) => saveSettings(new Request('http://localhost/api/calendar/sync-settings', {
  method: 'PUT', headers: { 'content-type': 'application/json', ...authHeaders(tutor) }, body: JSON.stringify(body),
}));
const synced = (tutor) => prisma.availability.findMany({ where: { userId: tutor.id, source: 'calendar_sync' } });

it('one save publishes the schedule, minus the events of both calendars', async () => {
  const { tutor, student, course } = await createParties();
  await connect(tutor);
  events = { personal: [event('09:00', '10:00')], recursos: [event('15:00', '16:00')] };

  expect((await put(tutor, { calendarIds: ['personal', 'recursos'], mode: 'busy', workingHours: HOURS })).status).toBe(200);
  await syncAvailabilityFromCalendar(tutor.id);

  await expect(assertSlotBookable(student.id, slot(tutor, course, '11:00', '12:00'))).resolves.toBeTruthy();
  await expect(assertSlotBookable(student.id, slot(tutor, course, '09:00', '10:00'))).rejects.toMatchObject({ code: 'OUTSIDE_AVAILABILITY' });
  await expect(assertSlotBookable(student.id, slot(tutor, course, '15:00', '16:00'))).rejects.toMatchObject({ code: 'OUTSIDE_AVAILABILITY' });

  // Saving again keeps the hours instead of adding them twice.
  await put(tutor, { calendarIds: ['personal'], mode: 'busy', workingHours: HOURS });
  expect(await prisma.availability.count({ where: { userId: tutor.id, source: 'manual' } })).toBe(HOURS.days.length);
});

it('refuses busy mode without hours, and anyone who is not a tutor', async () => {
  const { tutor, student } = await createParties();
  const res = await put(tutor, { calendarIds: ['personal'], mode: 'busy' });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ code: 'WORKING_HOURS_REQUIRED' });
  expect((await put(tutor, { calendarIds: [], mode: 'available' })).status).toBe(400);
  expect((await put(student, { calendarIds: ['personal'], mode: 'available' })).status).toBe(403);
});

it('an event added after the last sync is seen before charging', async () => {
  const { tutor, student, course } = await createParties();
  await connect(tutor);
  await put(tutor, { calendarIds: ['personal'], mode: 'busy', workingHours: HOURS });
  await syncAvailabilityFromCalendar(tutor.id);
  await prisma.schedule.update({ where: { userId: tutor.id }, data: { calendarLastSyncedAt: new Date(Date.now() - 86_400_000) } });

  events.personal = [event('11:00', '12:00')];
  await expect(assertSlotBookable(student.id, slot(tutor, course, '11:00', '12:00'))).rejects.toMatchObject({ code: 'OUTSIDE_AVAILABILITY' });
});

it('several syncs of the same tutor at once do not duplicate the blocks', async () => {
  const { tutor } = await createParties();
  await connect(tutor);
  await put(tutor, { calendarIds: ['personal'], mode: 'busy', workingHours: HOURS });
  await Promise.all(Array.from({ length: 5 }, () => syncAvailabilityFromCalendar(tutor.id)));
  expect(await synced(tutor)).toHaveLength(60);
});

it('the daily job takes connected tutors only, the longest without a sync first', async () => {
  const [old, recent, revoked, unconnected] = await Promise.all(Array.from({ length: 4 }, async () => (await createParties()).tutor));
  for (const [tutor, at] of [[old, '2026-01-01'], [recent, '2026-02-01'], [revoked, '2026-01-01'], [unconnected, '2026-01-01']]) {
    await put(tutor, { calendarIds: ['personal'], mode: 'available' });
    await prisma.schedule.update({ where: { userId: tutor.id }, data: { calendarLastSyncedAt: new Date(at) } });
  }
  await Promise.all([old, recent, revoked].map(connect));
  await prisma.googleCalendarCredential.update({ where: { userId: revoked.id }, data: { revokedAt: new Date() } });
  // Chose their calendar before several could be chosen.
  await prisma.schedule.update({ where: { userId: recent.id }, data: { calendarSyncIds: [] } });

  const ids = await findTutorIdsToSync();
  expect(ids.filter((id) => [old, recent, revoked, unconnected].some((t) => t.id === id))).toEqual([old.id, recent.id]);
});

describe('disconnecting and connecting again', () => {
  const leave = (tutor) => disconnect(new Request('http://localhost/api/calendar/disconnect', { method: 'POST', headers: authHeaders(tutor) }));
  const modeOf = async (tutor) => (await prisma.schedule.findUnique({ where: { userId: tutor.id } })).calendarSyncMode;

  it('«busy» comes back with its first sync: the events never become hours to book', async () => {
    const { tutor, student, course } = await createParties();
    await connect(tutor);
    events.personal = [event('09:00', '10:00'), event('21:00', '22:00')];
    await put(tutor, { calendarIds: ['personal'], mode: 'busy', workingHours: HOURS });
    await syncAvailabilityFromCalendar(tutor.id);

    // Without Google the weekly hours are published as they are.
    expect(await (await leave(tutor)).json()).toMatchObject({ success: true, removedSyncedBlocks: expect.any(Number) });
    expect(await synced(tutor)).toEqual([]);
    await expect(assertSlotBookable(student.id, slot(tutor, course, '09:00', '10:00'))).resolves.toBeTruthy();
    await leave(tutor); // twice: a second click loses nothing

    await connect(tutor);
    // Google fails on the way back: still as disconnected, not without hours.
    calendarService.listEvents.mockRejectedValueOnce(new Error('down'));
    await expect(syncAvailabilityFromCalendar(tutor.id)).rejects.toMatchObject({ code: 'CALENDAR_READ_FAILED' });
    await expect(assertSlotBookable(student.id, slot(tutor, course, '11:00', '12:00'))).resolves.toBeTruthy();

    expect(await syncAvailabilityFromCalendar(tutor.id)).toMatchObject({ mode: 'busy', warning: null });
    expect(await modeOf(tutor)).toBe('busy');
    await expect(assertSlotBookable(student.id, slot(tutor, course, '11:00', '12:00'))).resolves.toBeTruthy();
    for (const [start, end] of [['09:00', '10:00'], ['21:00', '22:00']]) {
      await expect(assertSlotBookable(student.id, slot(tutor, course, start, end))).rejects.toMatchObject({ code: 'OUTSIDE_AVAILABILITY' });
    }
  });

  it('«available» stays «available»', async () => {
    const { tutor } = await createParties();
    await connect(tutor);
    events.personal = [event('09:00', '10:00')];
    await put(tutor, { calendarIds: ['personal'], mode: 'available' });
    await leave(tutor);
    await connect(tutor);
    expect(await syncAvailabilityFromCalendar(tutor.id)).toMatchObject({ mode: 'available', total: 1 });
    expect(await modeOf(tutor)).toBe('available');
  });
});
