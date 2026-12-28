/** Términos y condiciones: complete in both languages and, in the packages section, true to the code. */
import React from 'react';
import { render, screen } from '@testing-library/react';
import TermsAndConditionsPage from '@/app/terms-and-conditions/page';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';
import { PACKAGE_MIN_HOURS } from '@/shared/payments/package-math';
import { PREPAID_MIN_VALID_DAYS, PREPAID_REFUND_CAUSES, PREPAID_REGRET_BUSINESS_DAYS, PREPAID_REMIND_DAYS, prepaidRefund } from '@/shared/payments/prepaid-package';

jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: { isLoggedIn: false }, loading: false }) }));
let mockDict;
jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({ t: (key) => key.split('.').reduce((acc, k) => acc?.[k], mockDict) ?? key }),
}));

const KEYS = Array.from({ length: 14 }, (_, i) => `s${i + 1}`);

it.each([['es', es], ['en', en]])('%s: shows the 14 sections in order, with every rule and no raw key', (_, dict) => {
  mockDict = dict;
  const { container } = render(<TermsAndConditionsPage />);
  const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(titles).toEqual(KEYS.map((k) => dict.termsOfUse[k].title));
  expect(titles.map((title) => Number.parseInt(title, 10))).toEqual(KEYS.map((_k, i) => i + 1));
  for (const k of KEYS) for (const item of dict.termsOfUse[k].items) expect(screen.getByText(item)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/termsOfUse\./);
  expect(container.querySelector('#paquetes h2')).toHaveTextContent(dict.termsOfUse.s7.title);
});

it.each([['es', es, ' %'], ['en', en, '%']])('%s: the numbers of the packages section are the ones the page applies', (locale, dict, pct) => {
  const text = dict.termsOfUse.s7.items.join(' ');
  const refund = prepaidRefund({ committedMinutes: 180, amount: 100 }, [], PREPAID_REFUND_CAUSES.STUDENT);
  for (const part of [`${refund}${pct}`, `${PACKAGE_MIN_HOURS} ho`, `${PREPAID_MIN_VALID_DAYS} d`, `${PREPAID_REMIND_DAYS} d`, `100${pct}`, `${PREPAID_REGRET_BUSINESS_DAYS} ${locale === 'es' ? 'días hábiles' : 'business days'}`]) expect(text).toContain(part);
});
