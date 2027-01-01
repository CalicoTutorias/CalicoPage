/**
 * The university a person chooses, against a real Postgres: who and what goes
 * first for them, and that nobody else learns it.
 */
import prisma from '@/lib/prisma';
import { PUT } from '@/app/api/users/[id]/route';
import { GET as getUniversityCourses } from '@/app/api/users/me/university-courses/route';
import { GET as getListedTutors } from '@/app/api/users/tutors/route';
import { getCourseAvailability } from '@/lib/services/course-availability.service';
import * as universityEmailRepo from '@/lib/repositories/university-email.repository';
import { authHeaders, createCourse, createTutorWithAvailability, createUser, offerCourse } from './helpers/factory';

afterAll(() => prisma.$disconnect());

const choose = (user, university) => prisma.user.update({ where: { id: user.id }, data: { university } });

async function tutorFrom(university, course) {
  const tutor = await createTutorWithAvailability();
  await choose(tutor, university);
  await offerCourse(tutor, course);
  return tutor;
}

const put = (user, body) => PUT(
  new Request('http://int.local', { method: 'PUT', headers: authHeaders(user), body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: user.id }) },
);
const coursesFor = async (user) => (
  await (await getUniversityCourses(new Request('http://int.local', { headers: authHeaders(user) }))).json()
).courseIds;

it('marks the tutors and the courses of the same university, without saying which one', async () => {
  const [course, elsewhere] = [await createCourse(), await createCourse()];
  const mine = await tutorFrom('eafit', course);
  const other = await tutorFrom('icesi', course);
  await tutorFrom('icesi', elsewhere);
  const student = await createUser();
  await choose(student, 'eafit');

  const { tutors } = await getCourseAvailability(course.id, { viewerId: student.id });
  expect(Object.fromEntries(tutors.map((t) => [t.id, t.sameUniversity]))).toEqual({ [mine.id]: true, [other.id]: false });
  expect(JSON.stringify(tutors)).not.toMatch(/eafit|icesi/);
  expect(await coursesFor(student)).toEqual([course.id]);

  const listed = await (await getListedTutors(new Request(`http://int.local/api/users/tutors?courseId=${course.id}`))).text();
  expect(listed).toContain(mine.id);
  expect(listed).not.toMatch(/eafit|icesi/);
});

it.each([null, 'other'])('orders nothing for who chose %s', async (choice) => {
  const course = await createCourse();
  const tutor = await tutorFrom(choice, course);
  const student = await createUser();
  await choose(student, choice);
  const { tutors } = await getCourseAvailability(course.id, { viewerId: student.id });
  expect(tutors.map(({ id, sameUniversity }) => [id, sameUniversity])).toEqual([[tutor.id, false]]);
  expect(await coursesFor(student)).toEqual([]);
});

it('accepts only a university of the list, and lets them take it out', async () => {
  const user = await createUser();
  expect((await put(user, { university: 'hogwarts' })).status).toBe(400);
  expect((await (await put(user, { university: 'unal' })).json()).user.university).toBe('unal');
  expect((await (await put(user, { university: null })).json()).user.university).toBeNull();
});

it('a verified email chooses the university only when they had not', async () => {
  const [undecided, decided] = [await createUser(), await createUser()];
  await choose(decided, 'other');
  for (const user of [undecided, decided]) {
    await universityEmailRepo.completeVerification(user.id, {
      email: `${user.id}@uniandes.edu.co`, universityCode: 'uniandes', verifiedAt: new Date(),
    });
  }
  const read = async ({ id }) => (await prisma.user.findUnique({ where: { id } })).university;
  expect(await read(undecided)).toBe('uniandes');
  expect(await read(decided)).toBe('other');
});
