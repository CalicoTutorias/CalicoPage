/**
 * Two bookings of the same tutor at the same instant, against a real Postgres:
 * the one that loses is aborted with a serialization failure, which says
 * nothing about the slot. It has to try again and answer with what it finds
 * there. The webhook and confirm-payment do this with every payment.
 */
import { Client } from 'pg';
import prisma from '@/lib/prisma';
import { createSessionWithParticipant } from '@/lib/repositories/session.repository';
import { createCourse, createTutor, createUser, resetSessionData } from './helpers/factory';

const HOUR = 60 * 60_000;
const watcher = new Client({ connectionString: process.env.DATABASE_URL });

beforeAll(() => watcher.connect());
beforeEach(resetSessionData);
afterAll(async () => {
  await watcher.end();
  await prisma.$disconnect();
});

/** Resolves once some query of this database is waiting for another one's lock. */
async function someoneIsBlocked() {
  for (let i = 0; i < 200; i += 1) {
    const { rows } = await watcher.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('The second booking never waited for the first one');
}

/**
 * The first booking stays open, with its rows written, until the second one is
 * waiting for it.
 */
async function race({ secondStartsAfterHours }) {
  const [tutor, course, first, second] = await Promise.all([createTutor(), createCourse(), createUser(), createUser()]);
  const start = Date.now() + 72 * HOUR;
  const booking = (hours) => ({
    courseId: course.id,
    tutorId: tutor.id,
    sessionType: 'Individual',
    startTimestamp: new Date(start + hours * HOUR),
    endTimestamp: new Date(start + (hours + 1) * HOUR),
    status: 'Accepted',
    locationType: 'Virtual',
  });

  let loser;
  await createSessionWithParticipant(booking(0), first.id, 15, {
    withinTransaction: async () => {
      loser = createSessionWithParticipant(booking(secondStartsAfterHours), second.id).then(
        (session) => ({ session }),
        (error) => ({ error }),
      );
      await someoneIsBlocked();
    },
  });

  return {
    ...(await loser),
    sessions: await prisma.session.count({ where: { tutorId: tutor.id } }),
    counted: (await prisma.tutorProfile.findUnique({ where: { userId: tutor.id } })).numSessions,
  };
}

it('for the same time: the second one learns that the slot is taken', async () => {
  const { error, sessions, counted } = await race({ secondStartsAfterHours: 0 });

  expect(error).toMatchObject({ code: 'SESSION_CONFLICT' });
  expect(sessions).toBe(1);
  expect(counted).toBe(1);
});

it('for different times: both are booked, once each', async () => {
  const { session, error, sessions, counted } = await race({ secondStartsAfterHours: 4 });

  expect(error).toBeUndefined();
  expect(session.id).toEqual(expect.any(String));
  expect(sessions).toBe(2);
  expect(counted).toBe(2);
});
