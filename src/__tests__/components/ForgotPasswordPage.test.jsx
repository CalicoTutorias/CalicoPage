/** Forgot password: the form has no cat, and both steps link back to login. */
import React from 'react';
import { render, screen } from '@testing-library/react';
import ForgotPasswordPage from '@/app/auth/forgot-password/page';
import { I18nProvider } from '@/lib/i18n';
import es from '@/lib/i18n/locales/es.json';
import routes from '@/routes';

// The real texts, not the English-only double of setupTests.
jest.mock('@/lib/i18n', () => jest.requireActual('@/lib/i18n'));

let mockSearch;
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => mockSearch,
}));
jest.mock('@/app/components/BrandMotion/CalicoCat', () => ({
  __esModule: true,
  default: ({ scene }) => <div data-testid="cat">{scene}</div>,
}));

const show = (search) => {
  mockSearch = new URLSearchParams(search);
  render(<I18nProvider><ForgotPasswordPage /></I18nProvider>);
};
const loginLink = () => screen.getByRole('link', { name: es.auth.verifyEmail.backToLogin });

test('the form shows its title without the cat, and links back to login', () => {
  show('');
  expect(screen.getByRole('heading', { name: es.auth.forgotPassword.title })).toBeInTheDocument();
  expect(screen.queryByTestId('cat')).not.toBeInTheDocument();
  expect(loginLink()).toHaveAttribute('href', routes.LOGIN);
});

test('the confirmation keeps the cat and links back to login', () => {
  show('sent=true');
  expect(screen.getByTestId('cat')).toHaveTextContent('verifyEmail');
  expect(loginLink()).toHaveAttribute('href', routes.LOGIN);
});
