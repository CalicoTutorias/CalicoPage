/**
 * Plan F9.1: Personas → Seguimiento against a real Postgres. What counts is
 * raw SQL over `sessions` (who canceled, test courses out, semester bounds in
 * Bogotá time) plus the admin's "El tutor asked" cancellation, which must land
 * on the tutor and still be told apart through the audit log. Mocked
 * repositories cannot check any of that.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { getTutorFollowUp } from '@/lib/services/tutor-follow-up.service';
import { cancelSession as adminCancelSession } from '@/lib/services/admin-session-detail.service';
import { createCourse, createSession, createUser } from './helpers/factory';

jest.mock('@/lib/services/calico-calendar.service');
jest.mock('@/lib/services/email.service');

const DAY = 24 * 60 * 60 * 1000;
// Mid-semester 2026-1 (Bogotá), in the past: other suites read "the newest
// session", so nothing here may start after the real now.
const NOW = new Date('2026-04-15T17:00:00Z');
const IN_SEMESTER = new Date('2026-03-10T15:00:00Z');
const LAST_SEMESTER = new Date('2025-11-10T15:00:00Z');

/** Tutors made here: their sessions are deleted after the suite. */
const tutors = [];
async function newTutor(name) {
  const tutor = await createUser({ isTutorApproved: true, name });
  tutors.push(tutor.id);
  return tutor;
}

async function testCourse() {
  const existing = await prisma.course.findUnique({ where: { code: 'TEST123' } });
  if (existing) return existing;
  const { careerId } = await createCourse();
  return prisma.course.create({
    data: { name: 'Curso de prueba', code: 'TEST123', basePrice: 1000, complexity: 'Foundational', careerId },
  });
}

/** A session of `tutor` rejected on `at` (its creation: the table keeps no rejection time). */
async function rejected(ctx, at) {
  const s = await createSession({ ...ctx, start: new Date(at.getTime() + 2 * DAY), status: 'Rejected' });
  return prisma.session.update({ where: { id: s.id }, data: { createdAt: at } });
}

/** A session canceled on `at` by `by` (a user id, or null for a rollback). */
async function canceled(ctx, at, by, reason = 'Motivo de prueba') {
  const s = await createSession({ ...ctx, start: new Date(at.getTime() + 2 * DAY), status: 'Accepted' });
  return prisma.session.update({
    where: { id: s.id },
    data: { status: 'Canceled', cancelledAt: at, cancelledBy: by, cancellationReason: reason, createdAt: at },
  });
}

let admin;
let student;
let course;

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN', name: 'Int admin' });
  student = await createUser({ name: 'Int student' });
  course = await createCourse();
});

afterAll(async () => {
  await prisma.session.deleteMany({ where: { tutorId: { in: tutors } } });
});

const rowOf = (report, tutor) => report.tutors.find((t) => t.id === tutor.id);

it('counts rejections and the tutor’s own cancellations, not Calico’s, rollbacks or the student’s', async () => {
  const tutor = await newTutor(`Int follow ${randomUUID().slice(0, 6)}`);
  const ctx = { tutor, student, course };

  await rejected(ctx, IN_SEMESTER);
  await rejected(ctx, new Date(IN_SEMESTER.getTime() + DAY));
  await canceled(ctx, IN_SEMESTER, tutor.id, 'Me enfermé');
  await canceled(ctx, IN_SEMESTER, admin.id); // Calico on its own
  await canceled(ctx, IN_SEMESTER, null); // payment rollback
  await canceled(ctx, IN_SEMESTER, student.id); // the student
  await createSession({ ...ctx, start: IN_SEMESTER, status: 'Completed' });

  const report = await getTutorFollowUp({ now: NOW });
  const row = rowOf(report, tutor);

  expect(report.period.label).toBe('2026-1');
  expect(row).toMatchObject({ rejected: 2, cancelled: 1, held: 1, noShows: null, reasons: [] });
  expect(row.incidents.map((i) => i.kind).sort()).toEqual(['cancelled', 'rejected', 'rejected']);
  expect(row.incidents.find((i) => i.kind === 'cancelled')).toMatchObject({
    reason: 'Me enfermé', viaCalico: false, course: { code: course.code },
  });
});

it('reads one semester at a time in Bogotá time, and everything with "all"', async () => {
  const tutor = await newTutor('Int semesters');
  const ctx = { tutor, student, course };
  await canceled(ctx, LAST_SEMESTER, tutor.id);
  // 2026-01-01 03:00 UTC is still 2025-12-31 in Bogotá: last semester.
  await canceled(ctx, new Date('2026-01-01T03:00:00Z'), tutor.id);
  await canceled(ctx, IN_SEMESTER, tutor.id);

  expect(rowOf(await getTutorFollowUp({ period: 'current', now: NOW }), tutor).cancelled).toBe(1);
  expect(rowOf(await getTutorFollowUp({ period: 'previous', now: NOW }), tutor).cancelled).toBe(2);
  expect(rowOf(await getTutorFollowUp({ period: 'all', now: NOW }), tutor)).toMatchObject({
    cancelled: 3, reasons: ['cancelledOrNoShow'],
  });
});

it('flags 5 rejections and lists the tutor first', async () => {
  const tutor = await newTutor('Int five rejections');
  const ctx = { tutor, student, course };
  for (let i = 0; i < 5; i += 1) await rejected(ctx, new Date(IN_SEMESTER.getTime() + i * DAY));

  const report = await getTutorFollowUp({ now: NOW });

  expect(rowOf(report, tutor)).toMatchObject({ rejected: 5, reasons: ['rejected'] });
  const firstUnflagged = report.tutors.findIndex((t) => t.reasons.length === 0);
  expect(report.tutors.indexOf(rowOf(report, tutor))).toBeLessThan(firstUnflagged === -1 ? Infinity : firstUnflagged);
});

it('leaves test-course sessions out', async () => {
  const tutor = await newTutor('Int test course');
  await canceled({ tutor, student, course: await testCourse() }, IN_SEMESTER, tutor.id);
  await rejected({ tutor, student, course: await testCourse() }, IN_SEMESTER);

  expect(rowOf(await getTutorFollowUp({ now: NOW }), tutor)).toMatchObject({ rejected: 0, cancelled: 0, incidents: [] });
});

it('lists approved tutors with nothing, suspended ones, and no student', async () => {
  const quiet = await newTutor('Int quiet');
  const suspended = await newTutor('Int suspended');
  await prisma.user.update({ where: { id: suspended.id }, data: { isActive: false, suspendedAt: NOW } });

  const report = await getTutorFollowUp({ now: NOW });

  expect(rowOf(report, quiet)).toMatchObject({ rejected: 0, cancelled: 0, suspended: false });
  expect(rowOf(report, suspended)).toMatchObject({ suspended: true });
  expect(rowOf(report, student)).toBeUndefined();
});

it('charges an admin cancellation to the tutor when the tutor asked, and marks it as made by Calico', async () => {
  const tutor = await newTutor('Int asked Calico');
  const now = new Date();
  const ctx = { tutor, student, course };
  const askedByTutor = await createSession({ ...ctx, start: new Date(now.getTime() + 3 * DAY) });
  const byCalico = await createSession({ ...ctx, start: new Date(now.getTime() + 4 * DAY) });

  await adminCancelSession({
    sessionId: askedByTutor.id, reason: 'La tutora canceló', adminId: admin.id, requestedBy: 'tutor', withDetail: false,
  });
  await adminCancelSession({
    sessionId: byCalico.id, reason: 'Calico la cancela', adminId: admin.id, withDetail: false,
  });

  const stored = await prisma.session.findUnique({ where: { id: askedByTutor.id } });
  expect(stored).toMatchObject({ status: 'Canceled', cancelledBy: tutor.id });
  expect((await prisma.session.findUnique({ where: { id: byCalico.id } })).cancelledBy).toBe(admin.id);

  const audit = await prisma.adminAuditLog.findFirst({ where: { action: 'SESSION_CANCEL', targetId: askedByTutor.id } });
  expect(audit).toMatchObject({ adminId: admin.id, payload: expect.objectContaining({ requestedBy: 'tutor' }) });

  const studentNotice = await prisma.notification.findFirst({ where: { sessionId: askedByTutor.id, userId: student.id } });
  expect(studentNotice.message).toBe(`Int asked Calico canceló tu tutoría de ${course.name}.`);

  const row = rowOf(await getTutorFollowUp({ now }), tutor);
  expect(row.cancelled).toBe(1);
  expect(row.incidents).toEqual([expect.objectContaining({
    id: askedByTutor.id, kind: 'cancelled', viaCalico: true, reason: 'La tutora canceló',
  })]);
});
