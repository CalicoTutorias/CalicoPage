/**
 * @jest-environment node
 *
 * The no-show rule (plan F7-A): when it can be reported and what it does to
 * the tutor's share. Amounts decided by the team on 2026-12-22.
 */

import {
  noShowWindow, noShowWindowState, penalizedTutorAmount, studentDidNotShow, studentNoShowTutorAmount,
} from '@/shared/sessions/no-show';

const SESSION = { startTimestamp: '2027-02-01T15:00:00.000Z', endTimestamp: '2027-02-01T16:00:00.000Z' };
const at = (iso) => new Date(iso);

it('opens 15 minutes after the start and closes 48 hours after the end', () => {
  expect(noShowWindow(SESSION)).toEqual({ from: at('2027-02-01T15:15:00.000Z'), to: at('2027-02-03T16:00:00.000Z') });
  expect(noShowWindowState(SESSION, at('2027-02-01T15:14:59.000Z'))).toBe('early');
  expect(noShowWindowState(SESSION, at('2027-02-01T15:15:00.000Z'))).toBe('open');
  expect(noShowWindowState(SESSION, at('2027-02-03T16:00:00.000Z'))).toBe('open');
  expect(noShowWindowState(SESSION, at('2027-02-03T16:00:01.000Z'))).toBe('closed');
});

it.each([
  ['no coupon', { amount: 45000, tutorPayoutBase: 45000, viaWompi: true }, 21374],
  ['4 500 coupon absorbed by Calico', { amount: 40500, tutorPayoutBase: 45000, viaWompi: true }, 21445],
  ['100 % coupon', { amount: 0, tutorPayoutBase: 45000, viaWompi: false }, 22500],
  ['group of 3', { amount: 54000, tutorPayoutBase: 54000, viaWompi: true }, 25732],
  ['manual payment, no gateway', { amount: 45000, tutorPayoutBase: 45000, viaWompi: false }, 22500],
  ['a base smaller than the fee', { amount: 1500, tutorPayoutBase: 500, viaWompi: true }, 0],
])('gives the tutor half after Wompi: %s', (_, payment, expected) => {
  expect(Math.round(studentNoShowTutorAmount(payment))).toBe(expected);
});

it('takes 30 % instead of 20 % on the penalized session, and the same half of a group surcharge', () => {
  expect(penalizedTutorAmount({ tutorPayoutBase: 45000 })).toBe(31500);
  expect(penalizedTutorAmount({ tutorPayoutBase: 54000, groupSurcharge: 9000 })).toBe(36000);
});

it('knows when the student was the one who did not come', () => {
  const noShows = (status, absentParty) => ({ noShows: [{ status, absentParty }] });
  expect(studentDidNotShow(noShows('Confirmed', 'Student'))).toBe(true);
  expect(studentDidNotShow(noShows('Confirmed', 'Tutor'))).toBe(false);
  expect(studentDidNotShow(noShows('Reported', 'Student'))).toBe(false);
  expect(studentDidNotShow({})).toBe(false);
  expect(studentDidNotShow(null)).toBe(false);
});
