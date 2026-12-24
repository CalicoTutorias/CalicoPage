/**
 * Integration keys (/api/integrations/v1) on a real Postgres: only the hash is
 * stored, scopes and revocation apply at once, every request is logged, and no
 * response carries contacts, links, free text or session money.
 */
import prisma from '@/lib/prisma';
import { GET as listKeys, POST as createKeyRoute } from '@/app/api/admin/integrations/keys/route';
import { POST as revokeRoute } from '@/app/api/admin/integrations/keys/[id]/revoke/route';
import { GET as requestsRoute } from '@/app/api/admin/integrations/keys/[id]/requests/route';
import { GET as getMe } from '@/app/api/integrations/v1/me/route';
import { GET as getSessions } from '@/app/api/integrations/v1/sessions/route';
import { GET as getEvents } from '@/app/api/integrations/v1/events/route';
import { GET as getCourses } from '@/app/api/integrations/v1/courses/route';
import { GET as getMetrics } from '@/app/api/integrations/v1/metrics/route';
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
  for (const [handler, path] of [[getSessions, 'sessions'], [getEvents, 'events'], [getMetrics, 'metrics?from=2026-12-01&to=2027-01-01']]) {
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
