/**
 * @jest-environment node
 *
 * Login, logout and password changes with real JWTs and bcrypt over a fake user
 * row: which sessions survive each one.
 */

process.env.JWT_SECRET = 'test-secret';

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { user: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() } },
}));
jest.mock('@/lib/services/email.service', () => ({ sendPasswordChangeConfirmation: jest.fn(async () => ({})) }));
jest.mock('@/lib/services/university-email.service', () => ({ onAccountVerified: jest.fn() }));
jest.mock('@/lib/services/tutor-listing.service', () => ({}));
jest.mock('@/lib/repositories/review.repository', () => ({}));

const bcrypt = require('bcrypt');
const { NextRequest } = require('next/server');
const prisma = require('@/lib/prisma').default;
const { signToken } = require('@/lib/auth/jwt');
const { authenticateRequest } = require('@/lib/auth/middleware');
const login = require('@/app/api/auth/login/route');
const logout = require('@/app/api/auth/logout/route');
const changePassword = require('@/app/api/auth/change-password/route');
const resetPassword = require('@/app/api/auth/reset-password/route');

const OLD = 'Vieja-Segura-2026!';
const NEW = 'Nueva-Segura-2027!';
const COOKIE = 'calico_auth_token';

let user;
let nextId = 0;
beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  user = {
    id: `u${nextId += 1}`, email: 'ana@x.co', name: 'Ana', role: 'STUDENT', isActive: true, isEmailVerified: true,
    tokenVersion: 3, passwordHash: await bcrypt.hash(OLD, 4), resetToken: 'hash', resetTokenExpiry: new Date(Date.now() + 60_000),
  };
  prisma.user.findUnique.mockImplementation(async () => ({ ...user }));
  prisma.user.findFirst.mockImplementation(async () => ({ ...user }));
  prisma.user.update.mockImplementation(async ({ data }) => {
    const { tokenVersion, ...rest } = data;
    user = { ...user, ...rest, tokenVersion: user.tokenVersion + (tokenVersion?.increment ?? 0) };
    return { ...user };
  });
});
afterEach(() => console.error.mockRestore());

const post = (route, { body = {}, token } = {}) => route.POST(new NextRequest('http://localhost/api/auth/x', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token && { cookie: `${COOKIE}=${token}` }) },
  body: JSON.stringify(body),
}));
const cookieOf = (res) => res.headers.get('set-cookie')?.match(new RegExp(`${COOKIE}=([^;]*)`))?.[1];
const sessionWorks = async (token) => {
  const auth = await authenticateRequest(new Request('http://localhost/', { headers: { authorization: `Bearer ${token}` } }));
  return auth.sub === user.id;
};

describe('login', () => {
  it('test_should_answer_a_google_account_like_a_wrong_password', async () => {
    user.passwordHash = null;
    const res = await post(login, { body: { email: user.email, password: OLD } });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('INVALID_CREDENTIALS');
  });
});

describe('logout', () => {
  it('test_should_kill_the_token_and_not_only_the_cookie', async () => {
    const token = signToken(user);
    const res = await post(logout, { token });
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toBe('');
    expect(await sessionWorks(token)).toBe(false);
  });

  it('test_should_do_nothing_when_already_logged_out', async () => {
    expect((await post(logout)).status).toBe(200);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('test_should_clear_the_cookie_and_say_so_when_the_token_could_not_be_revoked', async () => {
    prisma.user.update.mockRejectedValue(new Error('db down'));
    const res = await post(logout, { token: signToken(user) });
    expect(res.status).toBe(500);
    expect(cookieOf(res)).toBe('');
  });
});

describe('change password', () => {
  const body = { currentPassword: OLD, newPassword: NEW };

  it('test_should_close_the_other_sessions_and_keep_this_one', async () => {
    const old = signToken(user);
    const res = await post(changePassword, { token: old, body });
    expect(res.status).toBe(200);
    expect(await bcrypt.compare(NEW, user.passwordHash)).toBe(true);
    expect(await sessionWorks(old)).toBe(false);
    expect(await sessionWorks(cookieOf(res))).toBe(true);
  });

  it('test_should_save_password_and_revocation_in_one_update_and_fail_if_it_fails', async () => {
    prisma.user.update.mockRejectedValue(new Error('db down'));
    const res = await post(changePassword, { token: signToken(user), body });
    expect(res.status).toBe(500);
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('test_should_tell_a_google_account_that_it_has_no_password', async () => {
    user.passwordHash = null;
    const res = await post(changePassword, { token: signToken(user), body });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('PASSWORD_NOT_SET');
  });

  it('test_should_stop_guessing_the_current_password_after_5_attempts', async () => {
    const token = signToken(user);
    const guess = () => post(changePassword, { token, body: { ...body, currentPassword: 'no-es-esta' } });
    for (let i = 0; i < 5; i += 1) expect((await guess()).status).toBe(401);
    expect((await guess()).status).toBe(429);
  });
});

describe('reset password', () => {
  it('test_should_close_every_session_and_use_up_the_link', async () => {
    const stolen = signToken(user);
    const res = await post(resetPassword, { body: { token: 'link', newPassword: NEW } });
    expect(res.status).toBe(200);
    expect(await sessionWorks(stolen)).toBe(false);
    expect(user.resetToken).toBeNull();
  });

  it('test_should_not_report_success_when_the_update_fails', async () => {
    prisma.user.update.mockRejectedValue(new Error('db down'));
    const res = await post(resetPassword, { body: { token: 'link', newPassword: NEW } });
    expect(res.status).toBe(500);
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });
});
