/**
 * @jest-environment node
 *
 * /api/admin/auth/* — the admin panel's own sign-in.
 *
 * The invariants:
 *   1. Only an account with role ADMIN gets a session. Anyone else gets no cookie.
 *   2. The session is the panel's own cookie, never the public site's.
 *   3. Nothing about an account's role leaks before the caller authenticates.
 *   4. No account is created or modified by signing in here.
 *
 * Real jwt + cookie helpers; the repository, Google verification and the rate
 * limiter are mocked.
 */

process.env.JWT_SECRET = 'test-secret-key';
process.env.JWT_EXPIRATION = '1h';

jest.mock('@/lib/repositories/user.repository', () => ({
  findByEmailWithPassword: jest.fn(),
  findByGoogleIdWithPassword: jest.fn(),
  findByIdWithPassword: jest.fn(),
  touchLastSeen: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
}));
jest.mock('@/lib/services/google-oauth.service', () => ({
  verifyGoogleToken: jest.fn(),
}));
jest.mock('@/lib/auth/rateLimit', () => ({
  rateLimit: jest.fn(() => null),
  getClientIp: jest.fn(() => '203.0.113.7'),
}));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { user: { findUnique: jest.fn() } },
}));

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { NextRequest, NextResponse } = require('next/server');
const userRepository = require('@/lib/repositories/user.repository');
const { verifyGoogleToken } = require('@/lib/services/google-oauth.service');
const { rateLimit } = require('@/lib/auth/rateLimit');
const prisma = require('@/lib/prisma').default;
const { signToken } = require('@/lib/auth/jwt');
const { POST: login } = require('@/app/api/admin/auth/login/route');
const { POST: google } = require('@/app/api/admin/auth/google/route');
const { GET: me } = require('@/app/api/admin/auth/me/route');
const { POST: logout } = require('@/app/api/admin/auth/logout/route');

const PASSWORD = 'correct horse battery';
let passwordHash;

const account = (overrides = {}) => ({
  id: 'user-1',
  email: 'ada@calico.com',
  name: 'Ada',
  role: 'ADMIN',
  isActive: true,
  isEmailVerified: true,
  tokenVersion: 0,
  profilePictureUrl: null,
  passwordHash,
  googleId: null,
  verificationToken: 'never-leaves',
  ...overrides,
});

const post = (path, body) =>
  new NextRequest(`http://localhost/api/admin/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const setCookie = (res) => res.headers.get('set-cookie');
const tokenFrom = (res) => /calico_admin_token=([^;]+)/.exec(setCookie(res) ?? '')?.[1];

beforeAll(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(() => {
  jest.clearAllMocks();
  rateLimit.mockReturnValue(null);
  userRepository.touchLastSeen.mockResolvedValue(undefined);
  prisma.user.findUnique.mockResolvedValue({ isActive: true, tokenVersion: 0 });
});

afterEach(() => {
  // Signing in to the panel never writes an account.
  expect(userRepository.create).not.toHaveBeenCalled();
  expect(userRepository.update).not.toHaveBeenCalled();
});

describe('POST /api/admin/auth/login', () => {
  it('opens the panel session for an ADMIN account', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account());

    const res = await login(post('login', { email: ' Ada@Calico.com ', password: PASSWORD }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(userRepository.findByEmailWithPassword).toHaveBeenCalledWith('ada@calico.com');
    expect(body).toEqual({
      success: true,
      user: { id: 'user-1', email: 'ada@calico.com', name: 'Ada', role: 'ADMIN', profilePictureUrl: null },
    });

    // The panel's own cookie, HttpOnly; the token is not in the body.
    expect(setCookie(res)).toMatch(/^calico_admin_token=.+; Max-Age=3600; Path=\/; HttpOnly; SameSite=Strict/);
    expect(setCookie(res)).not.toContain('calico_auth_token');
    expect(JSON.stringify(body)).not.toContain(tokenFrom(res));
    expect(jwt.decode(tokenFrom(res))).toMatchObject({ sub: 'user-1', aud: 'calico-admin', role: 'ADMIN' });
  });

  it('refuses a valid account that is not ADMIN, with no cookie', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account({ role: 'STUDENT' }));

    const res = await login(post('login', { email: 'ada@calico.com', password: PASSWORD }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'NOT_ADMIN' });
    expect(setCookie(res)).toBeNull();
  });

  it('does not reveal that an account is an admin to someone with the wrong password', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account());
    const wrongPassword = await login(post('login', { email: 'ada@calico.com', password: 'nope' }));

    userRepository.findByEmailWithPassword.mockResolvedValue(null);
    const noAccount = await login(post('login', { email: 'nobody@calico.com', password: 'nope' }));

    for (const res of [wrongPassword, noAccount]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, error: 'INVALID_CREDENTIALS' });
      expect(setCookie(res)).toBeNull();
    }
  });

  it('treats an account without a password (created with Google) as wrong credentials', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account({ passwordHash: null }));

    const res = await login(post('login', { email: 'ada@calico.com', password: PASSWORD }));

    expect(res.status).toBe(401);
    expect(setCookie(res)).toBeNull();
  });

  it('refuses a disabled admin', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account({ isActive: false }));

    const res = await login(post('login', { email: 'ada@calico.com', password: PASSWORD }));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('ACCOUNT_DISABLED');
    expect(setCookie(res)).toBeNull();
  });

  it('refuses an unverified email', async () => {
    userRepository.findByEmailWithPassword.mockResolvedValue(account({ isEmailVerified: false }));

    const res = await login(post('login', { email: 'ada@calico.com', password: PASSWORD }));

    expect(res.status).toBe(403);
    expect(setCookie(res)).toBeNull();
  });

  it('rejects a malformed body without touching the database', async () => {
    const res = await login(post('login', { email: 'not-an-email' }));

    expect(res.status).toBe(400);
    expect(userRepository.findByEmailWithPassword).not.toHaveBeenCalled();
  });

  it('stops at the rate limit before reading anything', async () => {
    rateLimit.mockReturnValue(NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 }));

    const res = await login(post('login', { email: 'ada@calico.com', password: PASSWORD }));

    expect(res.status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('admin-login:203.0.113.7', expect.any(Object));
    expect(userRepository.findByEmailWithPassword).not.toHaveBeenCalled();
  });
});

describe('POST /api/admin/auth/google', () => {
  const googleIdentity = { googleId: 'g-1', email: 'Ada@Calico.com', name: 'Ada', picture: null };

  it('opens the panel session for an ADMIN account known by its Google id', async () => {
    verifyGoogleToken.mockResolvedValue(googleIdentity);
    userRepository.findByGoogleIdWithPassword.mockResolvedValue(account({ googleId: 'g-1', passwordHash: null }));

    const res = await google(post('google', { idToken: 'id-token' }));

    expect(res.status).toBe(200);
    expect(jwt.decode(tokenFrom(res))).toMatchObject({ sub: 'user-1', aud: 'calico-admin' });
    expect(userRepository.findByEmailWithPassword).not.toHaveBeenCalled();
  });

  it('finds the account by the address Google verified, without linking it', async () => {
    verifyGoogleToken.mockResolvedValue(googleIdentity);
    userRepository.findByGoogleIdWithPassword.mockResolvedValue(null);
    userRepository.findByEmailWithPassword.mockResolvedValue(account());

    const res = await google(post('google', { idToken: 'id-token' }));

    expect(res.status).toBe(200);
    expect(userRepository.findByEmailWithPassword).toHaveBeenCalledWith('ada@calico.com');
  });

  it('refuses a Google account that is not ADMIN', async () => {
    verifyGoogleToken.mockResolvedValue(googleIdentity);
    userRepository.findByGoogleIdWithPassword.mockResolvedValue(account({ role: 'STUDENT' }));

    const res = await google(post('google', { idToken: 'id-token' }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'NOT_ADMIN' });
    expect(setCookie(res)).toBeNull();
  });

  it('refuses a Google identity with no account, and creates none', async () => {
    verifyGoogleToken.mockResolvedValue(googleIdentity);
    userRepository.findByGoogleIdWithPassword.mockResolvedValue(null);
    userRepository.findByEmailWithPassword.mockResolvedValue(null);

    const res = await google(post('google', { idToken: 'id-token' }));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('NOT_ADMIN');
    expect(setCookie(res)).toBeNull();
  });

  it('refuses a token Google does not vouch for', async () => {
    verifyGoogleToken.mockRejectedValue(new Error('Invalid Google token'));

    const res = await google(post('google', { idToken: 'forged' }));

    expect(res.status).toBe(401);
    expect(userRepository.findByGoogleIdWithPassword).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/auth/me', () => {
  const request = (cookie) =>
    new NextRequest('http://localhost/api/admin/auth/me', { headers: cookie ? { cookie } : {} });
  const panelToken = (who) => signToken(who, { audience: 'calico-admin' });

  it('returns the signed-in admin from the panel session', async () => {
    userRepository.findByIdWithPassword.mockResolvedValue(account());

    const res = await me(request(`calico_admin_token=${panelToken(account())}`));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.user).toEqual({ id: 'user-1', email: 'ada@calico.com', name: 'Ada', role: 'ADMIN', profilePictureUrl: null });
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|never-leaves/);
  });

  it('does not count a public-site session, even of an admin', async () => {
    const res = await me(request(`calico_auth_token=${signToken(account())}`));

    expect(res.status).toBe(401);
    expect(userRepository.findByIdWithPassword).not.toHaveBeenCalled();
  });

  it('refuses a panel session whose account stopped being ADMIN', async () => {
    userRepository.findByIdWithPassword.mockResolvedValue(account({ role: 'STUDENT' }));

    const res = await me(request(`calico_admin_token=${panelToken(account())}`));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('NOT_ADMIN');
  });

  it('is 401 with no session', async () => {
    const res = await me(request());

    expect(res.status).toBe(401);
  });
});

describe('POST /api/admin/auth/logout', () => {
  it('clears the panel cookie and only that one', async () => {
    const res = await logout();

    expect(res.status).toBe(200);
    expect(setCookie(res)).toMatch(/^calico_admin_token=; Max-Age=0/);
    expect(setCookie(res)).not.toContain('calico_auth_token');
  });
});
