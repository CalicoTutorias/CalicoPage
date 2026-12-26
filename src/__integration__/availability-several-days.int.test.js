/**
 * @jest-environment node
 *
 * The same weekly block on several days, on real Postgres.
 */
import prisma from '@/lib/prisma';
import { POST } from '@/app/api/availabilities/route';
import { authHeaders, createTutor, createUser } from './helpers/factory';

const post = (user, body) => POST(new Request('http://localhost/api/availabilities', {
  method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders(user) }, body: JSON.stringify(body),
}));
const blocksOf = async (user) => (await prisma.availability.findMany({
  where: { userId: user.id }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
})).map((b) => `${b.dayOfWeek} ${b.startTime.toISOString().slice(11, 16)}-${b.endTime.toISOString().slice(11, 16)} ${b.label}`);

it('creates the free days, skips the ones with a block at those hours and says which', async () => {
  const tutor = await createTutor();
  expect((await post(tutor, { daysOfWeek: [2], startTime: '09:00', endTime: '11:00', label: '  Mañanas ' })).status).toBe(201);

  const res = await post(tutor, { daysOfWeek: [1, 2, 3, 3], startTime: '08:00', endTime: '10:00' });
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ success: true, createdDays: [1, 3], skippedDays: [2] });
  // Right after the one that exists there is no clash.
  expect((await post(tutor, { daysOfWeek: [2], startTime: '11:00', endTime: '12:00' })).status).toBe(201);
  expect(await blocksOf(tutor)).toEqual(['1 08:00-10:00 null', '2 09:00-11:00 Mañanas', '2 11:00-12:00 null', '3 08:00-10:00 null']);

  const again = await post(tutor, { daysOfWeek: [1, 2, 3], startTime: '08:00', endTime: '10:00' });
  expect(again.status).toBe(409);
  expect(await again.json()).toMatchObject({ code: 'OVERLAP' });
  expect(await blocksOf(tutor)).toHaveLength(4);
});

it('refuses invalid days and hours, and anyone who is not a tutor', async () => {
  const [tutor, student] = await Promise.all([createTutor(), createUser()]);
  const hours = { startTime: '08:00', endTime: '10:00' };
  const statuses = await Promise.all([
    post(tutor, { ...hours, daysOfWeek: [] }),
    post(tutor, { ...hours, daysOfWeek: [7] }),
    post(tutor, hours),
    post(tutor, { daysOfWeek: [1], startTime: '08:00', endTime: '08:30' }),
    post(tutor, { daysOfWeek: [1], startTime: '10:00', endTime: '08:00' }),
    post(student, { ...hours, daysOfWeek: [1] }),
  ]);
  expect(statuses.map((r) => r.status)).toEqual([400, 400, 400, 400, 400, 403]);
  expect(await blocksOf(tutor)).toEqual([]);
});

it('a one-time block keeps its date and its name', async () => {
  const tutor = await createTutor();
  expect((await post(tutor, { recurring: false, specificDate: '2099-01-05', startTime: '08:00', endTime: '10:00', label: 'Parciales' })).status).toBe(201);
  expect(await prisma.availability.findFirst({ where: { userId: tutor.id } })).toMatchObject({ recurring: false, dayOfWeek: 1, label: 'Parciales' });
});
