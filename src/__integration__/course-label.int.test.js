/**
 * Two courses called the same ("Estática" in two careers), end to end against a
 * real Postgres: emails, notifications and the sessions the page reads name the
 * career; a course with a name of its own is left alone everywhere.
 */
import prisma from '@/lib/prisma';
import * as emailService from '@/lib/services/email.service';
import { send } from '@/lib/services/session-chat.service';
import { getAllCourses } from '@/lib/services/academic.service';
import { getSessionsByStudent } from '@/lib/services/session.service';
import { GET as sessionRoute } from '@/app/api/sessions/[id]/route';
import { authHeaders, createCourse, createSession, createTutor, createUser, resetSessionData } from './helpers/factory';

jest.mock('@/lib/services/email.service');

async function namedCourse(name, careerName) {
  const course = await createCourse();
  await prisma.career.update({ where: { id: course.careerId }, data: { name: careerName } });
  return prisma.course.update({ where: { id: course.id }, data: { name } });
}

async function book(course) {
  const [tutor, student] = await Promise.all([createTutor(), createUser({ name: 'Sara' })]);
  const session = await createSession({ tutor, student, course, start: new Date(Date.now() + 10 * 60_000) });
  return { tutor, student, session };
}

/** What a chat message to the tutor writes: the name in the email and in the notification. */
async function writtenTo({ tutor, student, session }) {
  await send({ sessionId: session.id, userId: student.id, body: 'Espérame 5 minutos' });
  const notification = await prisma.notification.findFirst({ where: { userId: tutor.id }, orderBy: { createdAt: 'desc' } });
  const [, params] = emailService.sendSessionChatEmail.mock.calls.at(-1);
  return { email: params.courseName, notification: notification.message };
}

let civil;
let mechanical;
let single;

beforeAll(async () => {
  [civil, mechanical, single] = await Promise.all([
    namedCourse('Estática', 'Ingeniería Civil'),
    namedCourse('Estática', 'Ingeniería Mecánica'),
    namedCourse('Termodinámica única', 'Ingeniería Mecánica'),
  ]);
});
beforeEach(() => jest.clearAllMocks());
afterAll(async () => {
  await resetSessionData();
  await prisma.course.deleteMany({ where: { id: { in: [civil.id, mechanical.id, single.id] } } });
  await prisma.$disconnect();
});

it('names the career in the email, the notification and the sessions of a repeated course', async () => {
  const booked = await book(civil);

  const written = await writtenTo(booked);
  expect(written.email).toBe('Estática (Ingeniería Civil)');
  expect(written.notification).toContain('tutoría de Estática (Ingeniería Civil).');

  const [listed] = await getSessionsByStudent(booked.student.id);
  expect(listed.course.name).toBe('Estática (Ingeniería Civil)');

  const res = await sessionRoute(
    new Request('http://localhost/api/test', { headers: authHeaders(booked.tutor) }),
    { params: Promise.resolve({ id: booked.session.id }) },
  );
  expect((await res.json()).session.course).toMatchObject({ id: civil.id, name: 'Estática (Ingeniería Civil)' });
});

it('leaves a course with a name of its own as it is', async () => {
  const written = await writtenTo(await book(single));
  expect(written.email).toBe('Termodinámica única');
  expect(written.notification).toContain('tutoría de Termodinámica única.');
});

it('gives the catalogue the label and keeps the name of the course', async () => {
  const courses = await getAllCourses();
  expect(courses.find((c) => c.id === mechanical.id)).toMatchObject({ name: 'Estática', label: 'Estática (Ingeniería Mecánica)' });
  expect(courses.find((c) => c.id === single.id)).toMatchObject({ name: 'Termodinámica única', label: 'Termodinámica única' });
});
