/**
 * Repasos of the level rule against a real Postgres: what createEvent stores,
 * and the daily notice to the admins when one starts soon below 11 students.
 */
import prisma from '@/lib/prisma';
import { createEvent as createByAdmin, cancelEvent } from '@/lib/services/event-admin.service';
import { notifyEventsBelowMinimum } from '@/lib/services/event-minimum.service';
import { resetEventData, createUser, createEvent } from './helpers/factory';

const HOUR_MS = 3_600_000;
const NOW = new Date('2027-02-10T11:00:00.000Z');
const inHours = (h) => new Date(NOW.getTime() + h * HOUR_MS);

const repaso = async (hours, over = {}) => (await createEvent({
  earningsRule: 'LEVEL_BASED', price: 16350, earlyBirdSlots: null, earlyBirdPercent: null,
  startsAt: inHours(hours), endsAt: inHours(hours + 2), ...over,
})).event;

async function confirm(event, n) {
  for (let i = 0; i < n; i += 1) {
    const user = await createUser();
    await prisma.eventRegistration.create({
      data: { eventId: event.id, userId: user.id, status: 'Confirmed', confirmedAt: NOW, listPrice: 16350, finalAmount: 16350 },
    });
  }
}
const noticesOf = (event) => prisma.notification.findMany({
  where: { type: 'event_below_minimum', metadata: { path: ['eventId'], equals: event.id } },
});

beforeEach(async () => {
  await resetEventData();
  await prisma.notification.deleteMany({ where: { type: 'event_below_minimum' } });
  await prisma.user.updateMany({ where: { role: 'ADMIN' }, data: { isActive: false } });
});
afterAll(() => prisma.$disconnect());

it('createEvent stores the rule and the minimum per tutor', async () => {
  const { tutors } = await createEvent();
  const admin = await createUser({ role: 'ADMIN' });
  const created = await createByAdmin({
    adminId: admin.id,
    data: {
      title: 'Repaso nivel', description: 'x', tutorIds: [tutors[0].id], startsAt: inHours(72).toISOString(),
      endsAt: inHours(74).toISOString(), modality: 'Virtual', meetingUrl: 'https://zoom.us/j/1', price: 16350,
    },
  });
  const row = await prisma.event.findUnique({ where: { id: created.id } });
  expect(row.earningsRule).toBe('LEVEL_BASED');
  expect(Number(row.tutorMinPayout)).toBe(135000);
});

it('tells every active admin once a day, and stops once it is cancelled', async () => {
  const [a, b] = await Promise.all([createUser({ role: 'ADMIN' }), createUser({ role: 'ADMIN' })]);
  const gone = await createUser({ role: 'ADMIN' });
  await prisma.user.update({ where: { id: gone.id }, data: { isActive: false } });
  const event = await repaso(36);
  await confirm(event, 10);

  expect(await notifyEventsBelowMinimum({ now: NOW })).toEqual({ belowMinimum: 1, notified: 2 });
  const first = await noticesOf(event);
  expect(first.map((n) => n.userId).sort()).toEqual([a.id, b.id].sort());
  expect(first[0].metadata).toMatchObject({ title: event.title, confirmed: 10, min: 11 });

  // created_at is the real clock: move it to the simulated day.
  await prisma.notification.updateMany({ where: { type: 'event_below_minimum' }, data: { createdAt: NOW } });
  expect(await notifyEventsBelowMinimum({ now: inHours(1) })).toEqual({ belowMinimum: 1, notified: 0 });
  expect(await notifyEventsBelowMinimum({ now: inHours(24) })).toEqual({ belowMinimum: 1, notified: 2 });

  await cancelEvent({ adminId: a.id, id: event.id, reason: 'No se completó el mínimo', now: inHours(25) });
  expect(await notifyEventsBelowMinimum({ now: inHours(26) })).toEqual({ belowMinimum: 0, notified: 0 });
});

it('leaves alone the ones that have 11, start later, already started, or need no minimum', async () => {
  await createUser({ role: 'ADMIN' });
  const full = await repaso(30);
  await confirm(full, 11);
  await repaso(49);
  await repaso(-1);
  await repaso(30, { price: 0 });
  await repaso(30, { tutorsUnpaid: true });
  await repaso(30, { earningsRule: 'MIN_OR_SHARE' });
  await repaso(30, { status: 'Draft' });

  expect(await notifyEventsBelowMinimum({ now: NOW })).toEqual({ belowMinimum: 0, notified: 0 });
});
