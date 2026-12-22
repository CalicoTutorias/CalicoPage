/**
 * The new interview for tutors (plan F9.5) on a real Postgres: what an
 * application needs, who opens the grades and who sees the videos.
 */
import prisma from '@/lib/prisma';
import { POST as apply } from '@/app/api/tutor-applications/route';
import { POST as presign } from '@/app/api/tutor-applications/grades/presigned-url/route';
import { POST as requestCourses } from '@/app/api/tutor/courses/route';
import { GET as adminDetail } from '@/app/api/admin/tutors/[userId]/route';
import { GET as adminGrades } from '@/app/api/admin/tutors/[userId]/grades/route';
import { GET as publicTutor } from '@/app/api/tutors/[id]/route';
import { authHeaders, createCourse, createTutor, createUser } from './helpers/factory';

jest.mock('@/lib/services/email.service');
jest.mock('@/lib/s3', () => ({
  ...jest.requireActual('@/lib/s3'),
  generateUploadUrl: jest.fn(async (key) => `https://s3/${key}`),
  generateDownloadUrl: jest.fn(async (key) => `https://s3/${key}?signed`),
  headObject: jest.fn(),
  setObjectTags: jest.fn(async () => {}),
}));
const s3 = jest.requireMock('@/lib/s3');
const VIDEO = 'https://youtu.be/x';

let admin;
let easy;
let hard;
beforeAll(async () => {
  jest.requireMock('@/lib/services/email.service').sendTutorApplicationNotification.mockResolvedValue({});
  admin = await createUser({ role: 'ADMIN' });
  [easy, hard] = await Promise.all([createCourse(), createCourse()]);
  hard = await prisma.course.update({ where: { id: hard.id }, data: { complexity: 'Challenging' } });
});
beforeEach(() => s3.headObject.mockResolvedValue({ contentType: 'application/pdf', contentLength: 1000 }));
afterAll(() => prisma.$disconnect());

const answer = async (res) => ({ status: res.status, ...(await res.json()) });
const post = async (route, user, body) => answer(await route(new Request('http://t/x', { method: 'POST', headers: authHeaders(user), body: JSON.stringify(body) })));
const get = async (route, params, user) => answer(await route(new Request('http://t/x', { headers: user ? authHeaders(user) : {} }), { params: Promise.resolve(params) }));
const newPhone = () => `+57 3${String(Math.random()).slice(2, 11).padEnd(9, '0')}`;
const form = (gradesS3Key, courses, phone = newPhone()) => ({
  reasonsToTeach: 'Me gusta mucho enseñar a otros.', courses, gradesS3Key, monitoringExperience: 'Cálculo, 2026-1',
  contactInfo: { phone, preferredMethod: 'WA', llave: '@int' },
});
const upload = async (user) => (await post(presign, user, { mimeType: 'application/pdf', fileSize: 1000 })).s3Key;

it('refuses a file that is not a PDF or a photo, or is too big', async () => {
  const user = await createUser();
  expect(await post(presign, user, { mimeType: 'text/html', fileSize: 10 })).toMatchObject({ status: 422, code: 'GRADES_INVALID_TYPE' });
  expect(await post(presign, user, { mimeType: 'image/png', fileSize: 11 * 1024 * 1024 })).toMatchObject({ status: 422, code: 'GRADES_TOO_LARGE' });
});

it('needs the own, uploaded grades and a video for the hard course; then only an admin opens them', async () => {
  const [user, other] = await Promise.all([createUser(), createUser()]);
  const key = await upload(user);
  const both = [{ courseId: easy.id, experience: 'Monitora' }, { courseId: hard.id, workSampleUrl: VIDEO }];
  const send = (grades, courses = both) => post(apply, user, form(grades, courses));

  expect(await send(undefined)).toMatchObject({ status: 422, code: 'GRADES_REQUIRED' });
  expect(await send(await upload(other))).toMatchObject({ status: 422, code: 'GRADES_REQUIRED' });
  s3.headObject.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'NOT_FOUND' }));
  expect(await send(key)).toMatchObject({ status: 422, code: 'GRADES_REQUIRED' });
  expect(await send(key, [{ courseId: hard.id }])).toMatchObject({ status: 422, code: 'VIDEO_REQUIRED', courseIds: [hard.id] });
  expect((await send(key, [{ courseId: hard.id, workSampleUrl: 'javascript:alert(1)' }])).status).toBe(422);
  expect(await prisma.tutorApplication.count({ where: { userId: user.id } })).toBe(0);

  expect((await send(key)).status).toBe(201);
  expect(s3.setObjectTags).toHaveBeenCalledWith(key, { status: 'confirmed' });

  const { latestApplication, tutorCourses } = await get(adminDetail, { userId: user.id }, admin);
  expect(latestApplication).toMatchObject({ hasGrades: true, monitoringExperience: 'Cálculo, 2026-1' });
  expect(latestApplication.gradesS3Key).toBeUndefined();
  expect(tutorCourses.find((tc) => tc.courseId === hard.id)).toMatchObject({ workSampleUrl: VIDEO, course: { complexity: 'Challenging' } });

  const open = (as) => get(adminGrades, { userId: user.id }, as);
  expect(await open(admin)).toMatchObject({ status: 200, url: `https://s3/${key}?signed` });
  expect((await open(user)).status).toBe(403);
  expect((await open()).status).toBe(401);
  expect((await get(adminGrades, { userId: other.id }, admin)).status).toBe(404);
});

it("a phone that is on someone else's account is explained, and nothing is saved", async () => {
  const [user, other] = await Promise.all([createUser(), createUser()]);
  const phone = newPhone();
  const send = async (as) => post(apply, as, form(await upload(as), [{ courseId: easy.id }], phone));
  expect((await send(other)).status).toBe(201);
  expect(await send(user)).toMatchObject({ status: 422, code: 'PHONE_IN_USE' });
  expect(await prisma.tutorApplication.count({ where: { userId: user.id } })).toBe(0);
});

it('an approved tutor needs the video too, and the public profile does not show it', async () => {
  const tutor = await createTutor();
  const ask = (courses) => post(requestCourses, tutor, { courses });
  expect(await ask([{ courseId: easy.id }, { courseId: hard.id }])).toMatchObject({ status: 422, error: 'VIDEO_REQUIRED', courseIds: [hard.id] });
  expect((await ask([{ courseId: easy.id }, { courseId: hard.id, workSampleUrl: VIDEO }])).status).toBe(201);
  await prisma.tutorCourse.updateMany({ where: { tutorId: tutor.id }, data: { status: 'Approved' } });

  const links = async (as) => (await get(publicTutor, { id: tutor.id }, as)).tutor.subjects.map((s) => s.workSampleUrl);
  expect(await links()).toEqual([undefined, undefined]);
  expect(await links(await createUser())).toEqual([undefined, undefined]);
  expect(await links(tutor)).toContain(VIDEO);
  expect(await links(admin)).toContain(VIDEO);
});
