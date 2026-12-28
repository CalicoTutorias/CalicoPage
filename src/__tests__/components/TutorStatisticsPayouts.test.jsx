/**
 * "Ingresos" of the tutor: what Calico already transferred, what it still owes
 * and where each figure comes from, from the state the server decides.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TutorIncomePage from '@/app/tutor/statistics/page';
import { useAuth } from '@/app/context/SecureAuthContext';
import { PaymentService } from '@/app/services/core/PaymentService';
import { ReviewService } from '@/app/services/core/ReviewService';

jest.mock('@/lib/i18n', () => {
  const en = require('@/lib/i18n/locales/en.json');
  const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), en) ?? path;
  const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
  const value = {
    t,
    locale: 'en',
    formatCurrency: (n) => `$${n}`,
    formatDate: (d, options) => new Date(d).toLocaleDateString('en-US', options),
  };
  return { useI18n: () => value };
});
jest.mock('@/app/services/core/PaymentService', () => ({ PaymentService: { getTutorPayments: jest.fn() } }));
jest.mock('@/app/services/core/ReviewService', () => ({ ReviewService: { getRating: jest.fn() } }));

// Wednesday, November 18, 2026, in Bogotá.
const NOW = new Date('2026-11-18T15:00:00.000Z');

// `tutorOwed` is what the server sends: the share stored on the payment. By
// default these are 2026 payments, stored at 85 % of their base.
function payment(id, state, overrides = {}) {
  const base = overrides.tutorPayoutBase ?? 100000;
  return {
    id,
    course: 'Estructuras de Datos',
    courseId: 'c1',
    studentName: 'Ana',
    amount: base,
    tutorPayoutBase: base,
    tutorOwed: base * 0.85,
    groupSurcharge: 0,
    tutorPayoutState: state,
    tutorPayoutAt: null,
    sessionStatus: 'Accepted',
    sessionStart: '2026-11-17T15:00:00.000Z',
    sessionEnd: '2026-11-17T16:00:00.000Z',
    createdAt: '2026-11-10T15:00:00.000Z',
    ...overrides,
  };
}
const on = (day) => ({ sessionStart: `${day}T15:00:00.000Z`, sessionEnd: `${day}T16:00:00.000Z` });

const card = (label) => screen.getByText(label).parentElement;
const history = () => within(screen.getByRole('region', { name: 'Payment history' }));

async function renderWith(payments) {
  PaymentService.getTutorPayments.mockResolvedValue({ success: true, payments });
  render(<TutorIncomePage />);
  await screen.findByText('Next payment');
  await waitFor(() => expect(document.querySelector('[aria-busy]')).toBeNull());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] });
  window.history.replaceState(null, '', '/tutor/statistics');
  useAuth.mockReturnValue({ user: { isLoggedIn: true, isTutor: true, uid: 'tutor-1', email: 't@x.co' }, loading: false });
  ReviewService.getRating.mockResolvedValue({ success: true, average: null, total: 0 });
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, reviews: [], pagination: { page: 1, pageSize: 6, total: 0, totalPages: 1, hasMore: false } }),
  }));
});

afterEach(() => jest.useRealTimers());

it('test_should_show_next_payment_only_for_what_is_owed', async () => {
  await renderWith([
    payment('owed', 'owed'),
    payment('paid', 'paid', { tutorPayoutBase: 50000 }),
    payment('upcoming', 'upcoming', { tutorPayoutBase: 70000 }),
    payment('waiting', 'awaiting_student', { tutorPayoutBase: 80000 }),
    payment('canceled', 'canceled', { tutorPayoutBase: 90000 }),
  ]);

  expect(within(card('Next payment')).getByText('$85000')).toBeInTheDocument();
});

it('test_should_keep_next_payment_when_the_filter_leaves_it_out', async () => {
  await renderWith([payment('old', 'owed', on('2026-02-10'))]);

  expect(within(card('Next payment')).getByText('$85000')).toBeInTheDocument();
  expect(within(card('Earnings this semester')).getByText('$0')).toBeInTheDocument();
});

it('test_should_show_earnings_as_received_plus_owed', async () => {
  await renderWith([
    payment('owed', 'owed'),
    payment('paid', 'paid', { tutorPayoutBase: 50000 }),
    payment('upcoming', 'upcoming', { tutorPayoutBase: 70000 }),
  ]);

  const earnings = within(card('Earnings this semester'));
  expect(earnings.getByText('$127500')).toBeInTheDocument();
  expect(earnings.getByText('Received: $42500 · To be paid: $85000')).toBeInTheDocument();
  expect(history().getByText('2 payments add up to $127500.')).toBeInTheDocument();
});

it('test_should_use_the_stored_share_when_calico_absorbed_a_coupon', async () => {
  await renderWith([payment('free', 'owed', { amount: 0, tutorPayoutBase: 50000 })]);

  expect(within(card('Next payment')).getByText('$42500')).toBeInTheDocument();
});

it('test_should_update_every_figure_at_once_without_asking_for_the_payments_again', async () => {
  await renderWith([
    payment('nov', 'paid', on('2026-11-17')),
    payment('oct', 'paid', { ...on('2026-10-06'), tutorPayoutBase: 50000 }),
    payment('sep', 'paid', { ...on('2026-09-06'), tutorPayoutBase: 20000 }),
  ]);
  expect(history().getByText('3 payments add up to $144500.')).toBeInTheDocument();
  expect(history().getByRole('button', { name: 'Oct: $42500' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('radio', { name: 'Month' }));

  expect(within(card('Earnings this month')).getByText('$85000')).toBeInTheDocument();
  expect(within(card('Earnings this month')).getByText('$42500 more than the month before')).toBeInTheDocument();
  expect(within(card('Sessions this month')).getByText('Same as the month before')).toBeInTheDocument();
  expect(history().getByText('1 payment adds up to $85000.')).toBeInTheDocument();
  expect(history().queryByRole('figure')).toBeNull(); // one week with money: no chart
  await waitFor(() => expect(ReviewService.getRating).toHaveBeenCalledWith('tutor-1', { from: '2026-11-01', to: '2026-12-01', courseId: '' }));
  expect(PaymentService.getTutorPayments).toHaveBeenCalledTimes(1);
});

it('test_should_not_compare_without_earlier_payments_nor_in_all', async () => {
  await renderWith([payment('nov', 'paid')]);
  expect(screen.queryByText(/than the semester before|Same as/)).toBeNull();

  fireEvent.click(screen.getByRole('radio', { name: 'All' }));

  expect(await screen.findByText('Earnings in total')).toBeInTheDocument();
  expect(screen.queryByText(/ than | as the /)).toBeNull();
});

it('test_should_filter_the_history_with_a_bar_and_clear_it', async () => {
  await renderWith([payment('nov', 'paid', on('2026-11-17')), payment('oct', 'paid', { ...on('2026-10-06'), course: 'Cálculo' })]);

  const bar = history().getByRole('button', { name: 'Oct: $85000' });
  fireEvent.click(bar);

  expect(bar).toHaveAttribute('aria-pressed', 'true');
  expect(history().getByText('Cálculo')).toBeInTheDocument();
  expect(history().queryByText('Estructuras de Datos')).toBeNull();
  expect(within(card('Earnings this semester')).getByText('$170000')).toBeInTheDocument();

  fireEvent.click(history().getByRole('button', { name: 'Clear filter' }));

  expect(history().getByText('Estructuras de Datos')).toBeInTheDocument();
});

it('test_should_keep_the_last_good_dates_while_new_ones_are_not_a_period', async () => {
  await renderWith([payment('nov', 'paid')]);
  fireEvent.click(screen.getByRole('radio', { name: 'Dates' }));
  expect(screen.getByLabelText('From')).toHaveValue('2026-07-01');

  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-06-01' } });

  expect(screen.getByRole('alert')).toHaveTextContent('The end date must be');
  expect(screen.getByText('Jul 1 to Dec 31, 2026, in every course.')).toBeInTheDocument();
});

it('test_should_show_the_rating_of_the_period_against_the_one_before', async () => {
  ReviewService.getRating.mockImplementation(async (id, { from }) => (
    from === '2026-07-01' ? { success: true, average: 4.75, total: 4 } : { success: true, average: 4.5, total: 2 }));
  await renderWith([payment('nov', 'paid')]);

  const rating = within(card('Rating this semester'));
  expect(rating.getByText('4.8')).toBeInTheDocument();
  expect(rating.getByText('4 reviews')).toBeInTheDocument();
  expect(rating.getByText('0.3 more than the semester before')).toBeInTheDocument();
});

it('test_should_say_in_each_row_whether_it_was_transferred_and_when', async () => {
  // 20:00 of October 31 in Bogotá.
  await renderWith([payment('paid', 'paid', { tutorPayoutAt: '2026-11-01T01:00:00.000Z' })]);

  expect(history().getByText('Paid')).toHaveAttribute('data-status', 'live');
  expect(history().getByText(/We transferred it to you on Oct 31, 2026\./)).toBeInTheDocument();
});

it.each([
  ['owed', 'To be paid', 'pending', '$85000'],
  ['under_review', 'Under review', 'review', '$85000'],
  ['upcoming', 'Upcoming', 'confirmed', '$85000'],
  ['awaiting_student', 'Not collected', 'pending', '$85000'],
  ['canceled', 'Canceled', 'canceled', '$0'],
  ['failed', 'Failed', 'canceled', '$0'],
])('test_should_label_and_explain_a_%s_payment', async (state, label, status, amount) => {
  await renderWith([payment('p1', state)]);

  const row = within(history().getByRole('listitem'));
  expect(row.getByText(label)).toHaveAttribute('data-status', status);
  expect(row.getByText(amount)).toBeInTheDocument();
  const en = require('@/lib/i18n/locales/en.json');
  expect(row.getByText((_, node) => node.tagName === 'P' && node.textContent.startsWith(en.tutorStats.transactions.payoutHint[state]))).toBeInTheDocument();
});

it('test_should_show_each_payment_with_the_commission_it_had', async () => {
  await renderWith([
    payment('old', 'paid'), // 85 % stored → 15 %
    payment('new', 'owed', { tutorOwed: 80000 }), // 2027-1 → 20 %
    payment('group', 'owed', { tutorPayoutBase: 54000, tutorOwed: 40500, groupSurcharge: 9000 }),
    payment('coupon', 'owed', { tutorOwed: 80000, discountAbsorber: 'SHARED' }),
    payment('package', 'owed', { tutorOwed: 80000, discountAbsorber: 'MIXED', fromPackage: true }),
  ]);

  expect(history().getAllByText(/^Calico fee/).map((node) => node.textContent)).toEqual([
    'Calico fee: 15%', 'Calico fee: 20%', 'Calico fee: 25% · group session', 'Calico fee: 20% · shared coupon',
    'Calico fee: 20% · package discount shared with Calico',
  ]);
});

it('test_should_explain_a_late_cancellation', async () => {
  const late = { lateCancellation: true, sessionStatus: 'Canceled', tutorOwed: 40000 };
  await renderWith([payment('owed', 'owed', late), payment('paid', 'paid', late)]);

  expect(history().getByText(/you get 40% and Calico will transfer it to you/)).toBeInTheDocument();
  expect(history().getByText('40% · the student canceled with less than 1 hour left')).toBeInTheDocument();
  expect(within(card('Earnings this semester')).getByText('$80000')).toBeInTheDocument();
  expect(within(card('Sessions this semester')).getByText('0')).toBeInTheDocument();
});

it('test_should_say_nothing_is_pending_once_everything_was_transferred', async () => {
  await renderWith([payment('paid', 'paid')]);

  expect(within(card('Next payment')).getByText('You have no pending payments.')).toBeInTheDocument();
});

it('test_should_offer_a_retry_instead_of_showing_zeros_when_the_payments_fail', async () => {
  PaymentService.getTutorPayments.mockResolvedValueOnce({ success: false });
  render(<TutorIncomePage />);
  expect(await screen.findByText("We couldn't load your payments.")).toBeInTheDocument();
  expect(screen.queryByText('Next payment')).toBeNull();

  PaymentService.getTutorPayments.mockResolvedValueOnce({ success: true, payments: [payment('p1', 'owed')] });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Next payment')).toBeInTheDocument();
});

it('test_should_offer_every_payment_when_the_filters_leave_none', async () => {
  await renderWith([payment('old', 'paid', on('2025-02-10'))]);

  fireEvent.click(history().getByRole('button', { name: 'See all payments' }));

  expect(history().getByText('1 payment adds up to $85000.')).toBeInTheDocument();
});
