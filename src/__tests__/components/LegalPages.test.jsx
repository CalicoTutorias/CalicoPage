/** Terms and privacy: same template, every legal text on the page, and an index made from the titles. */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import PrivacyPolicy from '@/app/privacy-policy/page';
import TermsAndConditionsPage from '@/app/terms-and-conditions/page';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

const mockBack = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ back: mockBack }) }));
let mockUser = { isLoggedIn: false };
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser, loading: false }) }));
let mockDict;
jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({ locale: 'es', setLocale: () => {}, t: (key) => key.split('.').reduce((acc, k) => acc?.[k], mockDict) ?? key }),
}));

const PAGES = [['termsOfUse', TermsAndConditionsPage], ['privacyPolicy', PrivacyPolicy]];
const CASES = PAGES.flatMap(([name, Page]) => [[name, 'es', Page, es], [name, 'en', Page, en]]);
const leaves = (value) => (typeof value === 'object' ? Object.values(value).flatMap(leaves) : [value]);
const count = (text, part) => text.split(part).length - 1;

beforeEach(() => {
  mockDict = es;
  mockUser = { isLoggedIn: false };
  mockBack.mockClear();
  delete window.navigation;
});

it.each(CASES)('%s (%s): the page says every word of the legal text, in order', (name, _locale, Page, dict) => {
  mockDict = dict;
  const { container } = render(<Page />);
  const article = container.querySelector('article');
  const hrefs = [...article.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  const { intro, ...rest } = dict[name];
  const sections = Object.keys(rest).filter((key) => /^s\d+$/.test(key)).sort((a, b) => a.slice(1) - b.slice(1));

  if (intro) expect(article).toHaveTextContent(intro);
  let from = 0;
  for (const key of sections) {
    const at = article.textContent.indexOf(rest[key].title, from);
    expect(at).toBeGreaterThanOrEqual(from);
    from = at;
    for (const text of leaves(rest[key]).filter((leaf) => leaf.trim())) {
      expect(hrefs.includes(text) || count(article.textContent, text.trim()) > 0).toBe(true);
    }
  }
  expect(container.textContent).not.toMatch(/(termsOfUse|privacyPolicy|landing|auth)\.\w/);
});

it.each(CASES)('%s (%s): the index lists the titles and each one leads to its section', (_name, _locale, Page, dict) => {
  mockDict = dict;
  const { container } = render(<Page />);
  const titles = [...container.querySelectorAll('article h2')];
  for (const nav of container.querySelectorAll('nav')) {
    const links = [...nav.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual(titles.map((h) => h.textContent));
    links.forEach((a, i) => expect(document.getElementById(a.getAttribute('href').slice(1))).toBe(titles[i].closest('section')));
  }
});

it('marks the section being read', () => {
  const { container } = render(<TermsAndConditionsPage />);
  const tops = { s1: -900, s2: -300, s3: 90 };
  container.querySelectorAll('article section').forEach((section) => {
    section.getBoundingClientRect = () => ({ top: tops[section.id] ?? 800 });
  });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 9000, configurable: true });
  fireEvent.scroll(window);
  const current = container.querySelector('aside [aria-current]');
  expect(current).toHaveTextContent(es.termsOfUse.s3.title);
});

it('"Volver" returns to the page they came from, or to the front page when there is none', () => {
  render(<PrivacyPolicy />);
  const back = within(screen.getByRole('main')).getByRole('link', { name: es.common.goBack });
  expect(back).toHaveAttribute('href', '/');

  window.navigation = { canGoBack: true };
  fireEvent.click(back);
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('offers access to visitors and the way in to who already has a session', () => {
  const { unmount } = render(<TermsAndConditionsPage />);
  expect(screen.getByRole('link', { name: es.auth.login.loginButton })).toHaveAttribute('href', '/auth/login');
  unmount();
  mockUser = { isLoggedIn: true };
  render(<TermsAndConditionsPage />);
  expect(screen.queryByRole('link', { name: es.auth.login.loginButton })).toBeNull();
  expect(screen.getByRole('link', { name: es.auth.emailVerified.goHome })).toHaveAttribute('href', '/home');
});
