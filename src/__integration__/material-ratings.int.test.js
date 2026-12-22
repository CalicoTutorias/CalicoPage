/**
 * F8.8 on real Postgres: a student's 1-5 stars for all the study material of a
 * tutoring session or of a repaso.
 *  - the CHECKs (applied after `db push` by globalSetup): session XOR event,
 *    1 to 5 stars;
 *  - one row per student and session/event, even when the first ratings race;
 *  - the services' gates: who can download is who can rate;
 *  - what the tutor and the admin read back (average, count), and the cascade.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import * as sessionMaterialService from '@/lib/services/session-material.service';
import * as eventMaterialService from '@/lib/services/event-material.service';
import { getTutorEvents } from '@/lib/services/event.service';
import {
  createCourse, createEvent, createSession, createUser, resetEventData, resetSessionData,
} from './helpers/factory';

const HOUR_MS = 3_600_000;

const insertRating = (studentId, sessionId, eventId, rating = 5) =>
  prisma.$executeRaw`
    INSERT INTO material_ratings (id, student_id, session_id, event_id, rating, updated_at)
    VALUES (${randomUUID()}, ${studentId}, ${sessionId}, ${eventId}, ${rating}, now())`;

const actor = (user, isAdmin = false) => ({ id: user.id, isAdmin });

/** A past session of `tutor` with `students`, one material file, and a review with a comment from each reviewer. */
async function sessionWithMaterial({ reviewers = [] } = {}) {
  const [tutor, student, classmate, stranger, admin] = await Promise.all([
    createUser({ isTutorApproved: true }),
    createUser(),
    createUser(),
    createUser(),
    createUser({ role: 'ADMIN' }),
  ]);
  const course = await createCourse();
  const session = await createSession({
    tutor, student, course, start: new Date(Date.now() - 3 * HOUR_MS), status: 'Completed',
  });
  await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId: classmate.id } });
  await prisma.sessionMaterial.create({
    data: {
      sessionId: session.id,
      s3Key: `session-materials/${session.id}/guia-a1b2c3.pdf`,
      fileName: 'Guía.pdf',
      mimeType: 'application/pdf',
      fileSize: 1234,
      createdById: tutor.id,
    },
  });
  const people = { tutor, student, classmate, stranger, admin };
  for (const who of reviewers) {
    await prisma.review.create({
      data: {
        sessionId: session.id, tutorId: tutor.id, studentId: people[who].id,
        rating: 5, comment: 'Muy clara', status: 'done', submittedAt: new Date(),
      },
    });
  }
  return { session, ...people };
}

/** A past repaso with one material and `student` Confirmed with the survey answered. */
async function repasoWithMaterial() {
  const startsAt = new Date(Date.now() - 3 * HOUR_MS);
  const { event, tutors: [tutor] } = await createEvent({ startsAt, endsAt: new Date(startsAt.getTime() + 2 * HOUR_MS), price: 0 });
  const [student, pending] = await Promise.all([createUser(), createUser()]);
  const register = (user, status) => prisma.eventRegistration.create({
    data: { eventId: event.id, userId: user.id, status, listPrice: 0, finalAmount: 0, confirmedAt: new Date() },
  });
  const registration = await register(student, 'Confirmed');
  await register(pending, 'Confirmed'); // no survey yet
  await prisma.eventSurveyResponse.create({ data: { registrationId: registration.id, attended: true, eventRating: 5 } });
  await prisma.eventMaterial.create({
    data: { eventId: event.id, url: 'https://www.youtube.com/watch?v=abc', fileName: 'Grabación' },
  });
  return { event, tutor, student, pending };
}

beforeEach(async () => {
  await resetEventData();
  await resetSessionData();
});
afterAll(() => prisma.$disconnect());

describe('material_ratings CHECKs (real Postgres)', () => {
  it('rejects a rating with neither or both of session_id and event_id', async () => {
    const { session, student } = await sessionWithMaterial();
    const { event } = await createEvent();

    await expect(insertRating(student.id, null, null)).rejects.toThrow(/material_ratings_session_xor_event/);
    await expect(insertRating(student.id, session.id, event.id)).rejects.toThrow(/material_ratings_session_xor_event/);
    await expect(insertRating(student.id, session.id, null)).resolves.toBe(1);
    await expect(insertRating(student.id, null, event.id)).resolves.toBe(1);
  });

  it.each([0, 6, -1])('rejects %i stars', async (stars) => {
    const { session, student } = await sessionWithMaterial();
    await expect(insertRating(student.id, session.id, null, stars)).rejects.toThrow(/material_ratings_rating_range/);
  });
});

describe('rating the material of a tutoring session (real Postgres)', () => {
  it('only a student with a review and a comment rates; rating again changes the one row', async () => {
    const { session, student, classmate, tutor, stranger, admin } = await sessionWithMaterial({ reviewers: ['student'] });
    const rate = (who, rating) => sessionMaterialService.rateMaterials({ sessionId: session.id, actor: who, rating });

    await expect(rate(actor(classmate), 5)).rejects.toMatchObject({ code: 'MATERIALS_LOCKED' });
    await expect(rate(actor(tutor), 5)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(rate(actor(admin, true), 5)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(rate(actor(stranger), 5)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await expect(rate(actor(student), 4)).resolves.toEqual({ rating: 4 });
    await expect(rate(actor(student), 5)).resolves.toEqual({ rating: 5 });

    const rows = await prisma.materialRating.findMany({ where: { sessionId: session.id } });
    expect(rows).toEqual([expect.objectContaining({ studentId: student.id, rating: 5, eventId: null })]);

    const mine = await sessionMaterialService.listMaterials({ sessionId: session.id, actor: actor(student) });
    expect(mine.myRating).toBe(5);
    const classmateView = await sessionMaterialService.listMaterials({ sessionId: session.id, actor: actor(classmate) });
    expect(classmateView).toMatchObject({ locked: true, myRating: null });
  });

  it('the tutor and the admin read the average of every student who rated', async () => {
    const { session, student, classmate, tutor, admin } = await sessionWithMaterial({ reviewers: ['student', 'classmate'] });
    await sessionMaterialService.rateMaterials({ sessionId: session.id, actor: actor(student), rating: 5 });
    await sessionMaterialService.rateMaterials({ sessionId: session.id, actor: actor(classmate), rating: 4 });

    for (const who of [actor(tutor), actor(admin, true)]) {
      const view = await sessionMaterialService.listMaterials({ sessionId: session.id, actor: who });
      expect(view.rating).toEqual({ average: 4.5, count: 2 });
      expect(view).not.toHaveProperty('myRating');
    }
  });

  it('two first ratings at once leave a single row', async () => {
    const { session, student } = await sessionWithMaterial({ reviewers: ['student'] });

    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((rating) =>
      sessionMaterialService.rateMaterials({ sessionId: session.id, actor: actor(student), rating })));

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await prisma.materialRating.count({ where: { sessionId: session.id } })).toBe(1);
  });

  it('nothing to rate once the material is gone', async () => {
    const { session, student } = await sessionWithMaterial({ reviewers: ['student'] });
    await prisma.sessionMaterial.deleteMany({ where: { sessionId: session.id } });

    await expect(sessionMaterialService.rateMaterials({ sessionId: session.id, actor: actor(student), rating: 5 }))
      .rejects.toMatchObject({ code: 'NO_MATERIALS' });
  });

  it('deleting the session deletes its ratings', async () => {
    const { session, student } = await sessionWithMaterial({ reviewers: ['student'] });
    await sessionMaterialService.rateMaterials({ sessionId: session.id, actor: actor(student), rating: 5 });

    await prisma.session.delete({ where: { id: session.id } });

    expect(await prisma.materialRating.count()).toBe(0);
  });
});

describe('rating the material of a repaso (real Postgres)', () => {
  it('a Confirmed registrant with the survey rates; the list, the admin and the tutor read it back', async () => {
    const { event, tutor, student, pending } = await repasoWithMaterial();
    const rate = (user, rating) => eventMaterialService.rateMaterials({ slug: event.slug, userId: user.id, rating });

    await expect(rate(pending, 5)).rejects.toMatchObject({ code: 'MATERIALS_LOCKED' });
    await expect(rate(tutor, 5)).rejects.toMatchObject({ code: 'MATERIALS_LOCKED' });

    await expect(rate(student, 3)).resolves.toEqual({ rating: 3 });
    await expect(rate(student, 4)).resolves.toEqual({ rating: 4 });

    const list = await eventMaterialService.listMaterialsForStudent({ slug: event.slug, userId: student.id });
    expect(list).toEqual({ materials: [expect.objectContaining({ fileName: 'Grabación' })], myRating: 4 });

    await expect(eventMaterialService.getMaterialRatingSummary(event.id)).resolves.toEqual({ average: 4, count: 1 });
    const [mine] = await getTutorEvents(tutor.id);
    expect(mine.materialRating).toEqual({ average: 4, count: 1 });

    expect(await prisma.materialRating.count({ where: { eventId: event.id } })).toBe(1);
  });

  it('the tutor sees no rating on a repaso nobody rated', async () => {
    const { tutor } = await repasoWithMaterial();

    const [mine] = await getTutorEvents(tutor.id);

    expect(mine.materialRating).toEqual({ average: null, count: 0 });
  });
});
