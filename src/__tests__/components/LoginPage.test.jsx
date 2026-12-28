/** Login page: where each way in leads, and errors in the person's language. */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LoginPage from '@/app/auth/login/page';
import { savePendingBooking } from '@/app/services/utils/pendingBooking';
import { I18nProvider } from '@/lib/i18n';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

// The real texts in both languages, not the English-only double of setupTests.
jest.mock('@/lib/i18n', () => jest.requireActual('@/lib/i18n'));

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockSearch;
jest.mock('next/navigation', () => {
  const router = { push: (...a) => mockPush(...a), replace: (...a) => mockReplace(...a) };
  return { useRouter: () => router, useSearchParams: () => mockSearch };
});

const VISITOR = { isLoggedIn: false };
const STUDENT = { isLoggedIn: true, phone: '+573001234567', careerId: 'c1' };
let mockAuth;
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth }));

// Google's own button is an iframe; what matters is what the page does with its answer.
let mockGoogle;
jest.mock('@/app/components/GoogleSignInButton/GoogleSignInButton', () => {
  const GoogleStub = (props) => { mockGoogle = props; return null; };
  return GoogleStub;
});

const TARGET = '/eventos/repaso-x?asistencia=abc123';
const page = () => <I18nProvider><LoginPage /></I18nProvider>;
const errors = es.auth.login.errors;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockSearch = new URLSearchParams();
  mockAuth = { user: VISITOR, loading: false, login: jest.fn() };
});

const submit = () => {
  fireEvent.change(screen.getByLabelText(es.auth.login.email), { target: { value: 'ana@uniandes.edu.co' } });
  fireEvent.change(screen.getByLabelText(es.auth.login.password), { target: { value: 'Secreta123!' } });
  fireEvent.click(screen.getByRole('button', { name: es.auth.login.loginButton }));
};

/** Email and Google both end in the auth context saying there is a user. */
const signedIn = (rerender) => {
  mockAuth = { ...mockAuth, user: STUDENT };
  rerender(page());
};

it.each([
  ['the asked page', { returnTo: TARGET }, TARGET],
  ['the home without one', {}, '/home'],
  ['the home when the target is another site', { returnTo: 'https://evil.example' }, '/home'],
  ['the home when the target hides another site', { returnTo: '//evil.example' }, '/home'],
])('with email, goes to %s', async (_, search, destination) => {
  mockSearch = new URLSearchParams(search);
  mockAuth.login.mockResolvedValue({ success: true });
  const { rerender } = render(page());
  submit();
  await waitFor(() => expect(mockAuth.login).toHaveBeenCalledWith({ email: 'ana@uniandes.edu.co', password: 'Secreta123!' }));
  signedIn(rerender);
  expect(mockReplace).toHaveBeenCalledWith(destination);
});

it('with Google, goes to the asked page', () => {
  mockSearch = new URLSearchParams({ returnTo: TARGET });
  const { rerender } = render(page());
  act(() => mockGoogle.onSuccess({ success: true }));
  signedIn(rerender);
  expect(mockReplace).toHaveBeenCalledWith(TARGET);
});

it('picks up the booking left half way', () => {
  savePendingBooking('/home/agendar?tutorId=t1');
  const { rerender } = render(page());
  signedIn(rerender);
  expect(mockReplace).toHaveBeenCalledWith('/home/agendar?tutorId=t1');
});

it.each([
  ['INVALID_CREDENTIALS', errors.wrongPassword],
  ['ACCOUNT_DISABLED', errors.accountDisabled],
  ['Login failed', errors.generic],
])('%s shows its text', async (error, text) => {
  mockAuth.login.mockResolvedValue({ success: false, error });
  render(page());
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});

it('says in English what went wrong with Google, never the code', () => {
  localStorage.setItem('locale', 'en');
  render(page());
  act(() => mockGoogle.onError('ACCOUNT_DISABLED'));
  expect(screen.getByRole('alert')).toHaveTextContent(en.auth.login.errors.accountDisabled);
  act(() => mockGoogle.onError('Invalid Google token'));
  expect(screen.getByRole('alert')).toHaveTextContent(en.auth.login.errors.googleFailed);
});

it('sends an unverified email to verify it, keeping the target', async () => {
  mockSearch = new URLSearchParams({ returnTo: TARGET });
  mockAuth.login.mockResolvedValue({ success: false, error: 'EMAIL_NOT_VERIFIED' });
  render(page());
  submit();
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/auth/verify-email?email=ana%40uniandes.edu.co&returnTo=${encodeURIComponent(TARGET)}`));
});

it('shows and hides the password with the keyboard-reachable button', () => {
  render(page());
  const input = screen.getByLabelText(es.auth.login.password);
  expect(input).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: es.auth.authModal.showPassword }));
  expect(input).toHaveAttribute('type', 'text');
  expect(screen.getByRole('button', { name: es.auth.authModal.hidePassword })).not.toHaveAttribute('tabindex', '-1');
});
