/**
 * Integration keys (/api/integrations/v1) on a real Postgres: only the hash is
 * stored, scopes and revocation apply at once, every request is logged, and no
 * response carries links, session money or contacts (tutor applicants aside).
 */
import { readFileSync } from 'node:fs';
import prisma from '@/lib/prisma';
import { GET as listKeys, POST as createKeyRoute } from '@/app/api/admin/integrations/keys/route';
import { POST as revokeRoute } from '@/app/api/admin/integrations/keys/[id]/revoke/route';
import { GET as requestsRoute } from '@/app/api/admin/integrations/keys/[id]/requests/route';
import { GET as getMe } from '@/app/api/integrations/v1/me/route';
import { GET as getSessions } from '@/app/api/integrations/v1/sessions/route';
import { GET as getEvents } from '@/app/api/integrations/v1/events/route';
import { GET as getCourses } from '@/app/api/integrations/v1/courses/route';
import { GET as getMetrics } from '@/app/api/integrations/v1/metrics/route';
import { GET as getApplications } from '@/app/api/integrations/v1/applications/route';
import { GET as getAdminUsers } from '@/app/api/admin/users/route';
import { pruneRequestLogs } from '@/lib/services/integration-key.service';
import { INTEGRATION_SCOPES } from '@/shared/integrations/scopes';
import {
  authHeaders, createCourse, createEvent, createSession, createUser, resetEventData, resetSessionData,
} from './helpers/factory';

const DAY_MS = 86_400_000;
const URL_BASE = 'http://localhost/api/integrations/v1';
let admin;

beforeEach(async () => {
  await resetSessionData();
  await resetEventData();
  await prisma.integrationKey.deleteMany();
  admin = await createUser({ role: 'ADMIN' });
});
afterAll(() => prisma.$disconnect());

const adminRequest = (user, body) => new Request('http://localhost/api/admin/integrations/keys', {
  method: body ? 'POST' : 'GET', headers: authHeaders(user), ...(body ? { body: JSON.stringify(body) } : {}),
});
const newKey = async (scopes = INTEGRATION_SCOPES) => {
  const res = await createKeyRoute(adminRequest(admin, { name: 'Panel central', scopes }));
  expect(res.status).toBe(201);
  return res.json();
};
const call = (handler, path, secret) =>
  handler(new Request(`${URL_BASE}/${path}`, { headers: { authorization: `Bearer ${secret}` } }));
const ctx = (id) => ({ params: Promise.resolve({ id }) });

it('test_should_store_only_the_hash_and_show_the_key_once', async () => {
  const { key, secret } = await newKey();
  const row = await prisma.integrationKey.findUnique({ where: { id: key.id } });
  expect(JSON.stringify(row)).not.toContain(secret);

  const listed = JSON.stringify(await (await listKeys(adminRequest(admin))).json());
  expect(listed).toContain(key.id);
  expect(listed).not.toContain(secret);
  expect(listed).not.toContain(row.keyHash);
});

it('test_should_only_let_admins_manage_keys', async () => {
  const student = await createUser();
  const body = { name: 'Intruso', scopes: ['sessions:read'] };
  expect((await createKeyRoute(adminRequest(student, body))).status).toBe(403);
  expect((await listKeys(adminRequest(student))).status).toBe(403);
  expect(await prisma.integrationKey.count()).toBe(0);
});

it('test_should_reject_unknown_scopes', async () => {
  const res = await createKeyRoute(adminRequest(admin, { name: 'Panel', scopes: ['payments:read'] }));
  expect(res.status).toBe(400);
});

it('test_should_enforce_the_scope_of_the_key', async () => {
  const { secret } = await newKey(['courses:read']);
  expect((await call(getCourses, 'courses', secret)).status).toBe(200);
  for (const [handler, path] of [[getSessions, 'sessions'], [getEvents, 'events'], [getApplications, 'applications'], [getMetrics, 'metrics?from=2026-12-01&to=2027-01-01']]) {
    expect((await call(handler, path, secret)).status).toBe(403);
  }
});

it('test_should_stop_working_as_soon_as_it_is_revoked', async () => {
  const { key, secret } = await newKey();
  expect((await call(getMe, 'me', secret)).status).toBe(200);
  expect((await revokeRoute(adminRequest(admin, {}), ctx(key.id))).status).toBe(200);
  expect((await call(getMe, 'me', secret)).status).toBe(401);

  const actions = await prisma.adminAuditLog.findMany({ where: { targetId: key.id }, select: { action: true } });
  expect(actions.map((a) => a.action).sort()).toEqual(['INTEGRATION_KEY_CREATE', 'INTEGRATION_KEY_REVOKE']);
});

it('test_should_not_open_the_admin_api_nor_accept_a_user_session', async () => {
  const { secret } = await newKey();
  const res = await getAdminUsers(new Request('http://localhost/api/admin/users', { headers: { authorization: `Bearer ${secret}` } }));
  expect(res.status).toBe(401);
  expect((await getMe(new Request(`${URL_BASE}/me`, { headers: authHeaders(admin) }))).status).toBe(401);
});

it('test_should_log_every_request_and_drop_old_logs', async () => {
  const { key, secret } = await newKey(['sessions:read']);
  await call(getSessions, 'sessions?limit=5', secret);
  await call(getSessions, 'sessions?serach=x', secret);
  await call(getCourses, 'courses', secret);

  const { requests } = await (await requestsRoute(adminRequest(admin), ctx(key.id))).json();
  expect(requests.map((r) => [r.path, r.query, r.status])).toEqual([
    ['/api/integrations/v1/courses', null, 403],
    ['/api/integrations/v1/sessions', 'serach=x', 400],
    ['/api/integrations/v1/sessions', 'limit=5', 200],
  ]);

  await prisma.integrationRequestLog.update({ where: { id: requests[0].id }, data: { createdAt: new Date(Date.now() - 91 * DAY_MS) } });
  expect(await pruneRequestLogs()).toBe(1);
  expect(await prisma.integrationRequestLog.count()).toBe(2);
});

it('test_should_never_return_contacts_links_free_text_or_session_money', async () => {
  const tutor = await createUser({ isTutorApproved: true, name: 'Tutora Visible', phoneNumber: '3001112233' });
  await prisma.tutorProfile.update({ where: { userId: tutor.id }, data: { llave: 'LLAVE-SECRETA' } });
  const student = await createUser({ name: 'Estudiante Privado', phoneNumber: '3004445566' });
  const course = await createCourse({ basePrice: 40000 });
  const held = await createSession({ tutor, student, course, start: new Date(Date.now() - DAY_MS), status: 'Completed' });
  const canceled = await createSession({ tutor, student, course, start: new Date(Date.now() + DAY_MS), status: 'Canceled' });
  await prisma.session.update({
    where: { id: canceled.id },
    data: { googleMeetLink: 'https://meet.google.com/priv', cancellationReason: 'motivo privado', cancelledAt: new Date(), notes: 'nota privada' },
  });
  const { event, tutors: [eventTutor] } = await createEvent();
  await prisma.event.update({
    where: { id: event.id },
    data: { meetingUrl: 'https://meet.google.com/evt', whatsappUrl: 'https://chat.whatsapp.com/evt', attendanceCode: 'CODIGO-PRIV' },
  });
  await prisma.payment.create({
    data: {
      sessionId: held.id, studentId: student.id, tutorId: tutor.id, amount: 98765, originalAmount: 98765, tutorPayoutBase: 98765, tutorPayoutAmount: 83950.25, status: 'paid',
    },
  });

  const { secret } = await newKey();
  const day = (offset) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
  const read = async (handler, path) => {
    const res = await call(handler, path, secret);
    const body = await res.json();
    expect([res.status, body.error]).toEqual([200, undefined]);
    return body;
  };
  const sessions = await read(getSessions, 'sessions');
  const events = await read(getEvents, 'events');
  const courses = await read(getCourses, `courses?search=${course.code}`);
  const metrics = await read(getMetrics, `metrics?from=${day(-7)}&to=${day(7)}`);

  expect(sessions.sessions.map((s) => s.id)).toEqual([canceled.id, held.id]);
  expect(sessions.sessions[1]).toMatchObject({ tutor: { id: tutor.id, name: 'Tutora Visible' }, studentsCount: 1, course: { id: course.id, code: course.code } });
  expect(events.events[0]).toMatchObject({ id: event.id, status: 'published', tutors: [{ id: eventTutor.id, name: eventTutor.name }] });
  expect(courses.courses.find((c) => c.id === course.id)).toMatchObject({ basePrice: 40000 });
  expect(metrics.current).toMatchObject({ sessionsHeld: 1, sessionsCanceled: 1 });

  const everything = JSON.stringify([sessions, events, courses, metrics]);
  for (const hidden of [
    '@', '3001112233', '3004445566', 'LLAVE-SECRETA', 'Estudiante Privado', student.id, 'meet.google', 'whatsapp',
    'CODIGO-PRIV', 'privad', '98765', 'calicoNet', 'gross', 'tutorPayout',
  ]) {
    expect(everything).not.toContain(hidden);
  }
});

describe('tutor applications', () => {
  beforeEach(() => prisma.tutorApplication.deleteMany());

  const applyTo = (user, course, data = {}) => prisma.tutorApplication.create({
    data: {
      userId: user.id, subjects: [course.id], reasonsToTeach: 'Me gusta explicar con ejemplos.',
      contactInfo: { phone: '+57 3007778899', preferredMethod: 'WA', llave: 'LLAVE-SECRETA' }, ...data,
    },
  });
  const read = async (secret, query = '') => {
    const res = await call(getApplications, `applications${query}`, secret);
    return { status: res.status, ...(await res.json()) };
  };

  it('test_should_return_the_answers_and_contact_without_payout_key_files_or_links', async () => {
    const course = await createCourse();
    const user = await createUser({ name: 'Ana Postulante', phoneNumber: '3007778899' });
    await prisma.user.update({ where: { id: user.id }, data: { careerId: course.careerId } });
    const old = await applyTo(user, course, {
      status: 'Rejected', rejectionReason: 'motivo interno', reviewedAt: new Date(), createdAt: new Date(Date.now() - 5 * DAY_MS),
    });
    const latest = await applyTo(user, course, { monitoringExperience: 'Cálculo, 2026-1', gradesS3Key: `tutor-grades/${user.id}/notas.pdf` });
    await prisma.tutorProfile.create({
      data: {
        userId: user.id,
        schoolEmail: 'ana@uni.local',
        tutorCourses: { create: { courseId: course.id, experience: 'La vi con 4,8', workSampleUrl: 'https://youtu.be/privado' } },
      },
    });
    const { secret } = await newKey(['applications:read']);

    const body = await read(secret);
    expect(body).toMatchObject({ status: 200, total: 2, limit: 50, offset: 0 });
    expect(body.applications[0]).toEqual({
      id: latest.id,
      status: 'Pending',
      createdAt: latest.createdAt.toISOString(),
      reviewedAt: null,
      applicant: { id: user.id, name: 'Ana Postulante', email: user.email, phone: '3007778899', career: { id: course.careerId, code: expect.any(String), name: 'Integración' } },
      reasonsToTeach: 'Me gusta explicar con ejemplos.',
      monitoringExperience: 'Cálculo, 2026-1',
      hasGrades: true,
      courses: [{ id: course.id, code: course.code, name: course.name, experience: 'La vi con 4,8', hasVideo: true }],
    });
    // The per-course answers belong to the latest application only.
    expect(body.applications[1]).toMatchObject({ id: old.id, hasGrades: false, courses: [{ id: course.id, experience: null, hasVideo: false }] });
    for (const hidden of ['LLAVE-SECRETA', 'ana@uni.local', 'tutor-grades', 'youtu.be', 'motivo interno']) {
      expect(JSON.stringify(body)).not.toContain(hidden);
    }
  });

  it('test_should_fall_back_to_the_phone_of_the_application', async () => {
    await applyTo(await createUser(), await createCourse());
    const { secret } = await newKey(['applications:read']);
    expect((await read(secret)).applications[0].applicant.phone).toBe('+57 3007778899');
  });

  it('test_migration_should_add_the_scope_only_to_active_keys_that_read_everything', async () => {
    const all = ['sessions:read', 'events:read', 'courses:read', 'metrics:read'];
    const full = await newKey(all);
    const partial = await newKey(['courses:read']);
    const revoked = await newKey(all);
    await revokeRoute(adminRequest(admin, {}), ctx(revoked.key.id));
    const sql = readFileSync('prisma/migrations/20270104000000_integration_keys_applications/migration.sql', 'utf8');
    await prisma.$executeRawUnsafe(sql);
    await prisma.$executeRawUnsafe(sql); // running it twice changes nothing

    const scopesOf = async ({ key }) => (await prisma.integrationKey.findUnique({ where: { id: key.id } })).scopes;
    expect(await scopesOf(full)).toEqual([...all, 'applications:read']);
    expect(await scopesOf(partial)).toEqual(['courses:read']);
    expect(await scopesOf(revoked)).toEqual(all);
    expect((await read(full.secret)).status).toBe(200);
  });

  it('test_should_filter_by_status_and_bogota_day_and_paginate', async () => {
    const course = await createCourse();
    const user = await createUser();
    // 23:30 of Jan 10 and 00:30 of Jan 11 in Bogotá.
    const first = await applyTo(user, course, { createdAt: new Date('2027-01-11T04:30:00Z') });
    const second = await applyTo(user, course, { createdAt: new Date('2027-01-11T05:30:00Z'), status: 'Approved' });
    const { secret } = await newKey(['applications:read']);
    const ids = async (query) => (await read(secret, query)).applications.map((a) => a.id);

    expect(await ids('?from=2027-01-10&to=2027-01-10')).toEqual([first.id]);
    expect(await ids('?from=2027-01-11')).toEqual([second.id]);
    expect(await ids('?status=Approved')).toEqual([second.id]);
    expect(await ids('?limit=1&offset=1')).toEqual([first.id]);
    expect(await read(secret, '?status=Accepted')).toMatchObject({ status: 400, field: 'status' });
    expect(await read(secret, '?from=2027-01-11&to=2027-01-10')).toMatchObject({ status: 400, field: 'to' });
  });
});
