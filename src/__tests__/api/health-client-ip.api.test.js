/**
 * @jest-environment node
 *
 * GET /api/health/client-ip: reports the IP the rate limiter sees. Only with
 * the admin secret.
 */

const { GET } = require('@/app/api/health/client-ip/route');

const req = (headers) => new Request('http://localhost/api/health/client-ip', { headers });

beforeEach(() => {
  process.env.ADMIN_SECRET = 'admin-secret';
  process.env.VERCEL = '1';
});
afterEach(() => {
  delete process.env.ADMIN_SECRET;
  delete process.env.VERCEL;
  delete process.env.PROXY_SHARED_SECRET;
});

it('refuses a caller without the admin secret', async () => {
  const res = await GET(req({ 'x-real-ip': '198.51.100.5' }));

  expect(res.status).toBe(401);
});

it('reports the edge IP on a direct call', async () => {
  const res = await GET(req({ 'x-admin-secret': 'admin-secret', 'x-real-ip': '198.51.100.5' }));
  const body = await res.json();

  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(body).toMatchObject({ clientIp: '198.51.100.5', proxySecretConfigured: false, proxySecretReceived: false });
});

it('reports the visitor IP forwarded by our proxy, never the secret', async () => {
  process.env.PROXY_SHARED_SECRET = 's3cret';

  const res = await GET(req({
    'x-admin-secret': 'admin-secret',
    'x-real-ip': '10.0.0.1',
    'x-calico-client-ip': '203.0.113.9',
    'x-calico-proxy-secret': 's3cret',
  }));
  const text = await res.text();

  expect(JSON.parse(text)).toMatchObject({ clientIp: '203.0.113.9', proxySecretConfigured: true, proxySecretReceived: true });
  expect(text).not.toContain('s3cret');
});
