/**
 * @jest-environment node
 *
 * GET /api/cron/sync-calendars only runs for Vercel Cron.
 */

jest.mock('@/lib/services/calendar-auto-sync.service', () => ({ syncAllTutors: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));

const { syncAllTutors } = require('@/lib/services/calendar-auto-sync.service');
const { GET } = require('@/app/api/cron/sync-calendars/route');

const request = (authorization) => new Request('http://localhost/api/cron/sync-calendars', {
  headers: authorization ? { authorization } : {},
});
const ORIGINAL = process.env.CRON_SECRET;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  process.env.CRON_SECRET = 'cron-secret';
  syncAllTutors.mockResolvedValue({ found: 2, synced: 2, failed: 0, pending: 0 });
});
afterEach(() => {
  process.env.CRON_SECRET = ORIGINAL;
  jest.restoreAllMocks();
});

it('syncs the tutors for Vercel Cron', async () => {
  const res = await GET(request('Bearer cron-secret'));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ success: true, found: 2, synced: 2, failed: 0, pending: 0 });
});

it.each([undefined, 'Bearer wrong'])('refuses %s', async (authorization) => {
  expect((await GET(request(authorization))).status).toBe(401);
  expect(syncAllTutors).not.toHaveBeenCalled();
});

it('answers 500 without details when the job fails', async () => {
  syncAllTutors.mockRejectedValue(new Error('db password'));
  const res = await GET(request('Bearer cron-secret'));
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain('db password');
});
