/** The card and the notification of a session its tutor did not answer. */
import React from 'react';
import { render, screen } from '@testing-library/react';
import SessionItem from '@/app/components/SessionsPanel/SessionItem';
import { sessionAction } from '@/app/components/SessionsPanel/classifySessions';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/components/CancellationModal/CancellationModal', () => function RefundWindow() { return null; });
jest.mock('@/app/components/ReviewModal/ReviewModal', () => function Review() { return null; });

const NOW = new Date('2027-02-10T15:00:00.000Z');
const session = (extra) => ({
  id: 's1', status: 'Rejected', tutorResponse: 'NoResponse', course: { name: 'Cálculo' }, tutor: { name: 'Carlos' },
  startTimestamp: '2027-02-11T22:00:00.000Z', endTimestamp: '2027-02-11T23:00:00.000Z',
  participants: [{ studentId: 'stu', student: { name: 'Laura' } }], payments: [{ status: 'paid', refundStatus: 'Pending', amount: 40000 }], ...extra,
});
const show = (given, role = 'student') => render(
  <I18nProvider initialLocale="es">
    <SessionItem session={given} role={role} user={{ uid: role === 'student' ? 'stu' : 'tut' }} now={NOW} onOpen={() => {}} onChanged={() => {}} />
  </I18nProvider>,
);

it('stands out with Reagendar tutoría and until when the same time can be taken', () => {
  show(session({ timeoutOutcome: 'Alternatives', rebookDeadlineAt: '2027-02-11T16:00:00.000Z' }));
  expect(screen.getByText('El tutor no respondió')).toBeInTheDocument();
  expect(screen.getByText(/Hasta el jueves.*11:00.* esta misma hora con otro tutor/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reagendar tutoría' })).toHaveAttribute('href', '/sessions/s1/reagendar');
});

it.each([
  ['nobody at that time', { timeoutOutcome: 'NoAlternatives', rebookDeadlineAt: null }],
  ['the limit passed', { timeoutOutcome: 'Alternatives', rebookDeadlineAt: '2027-02-10T14:00:00.000Z' }],
  ['not told yet: it expired at night', {}],
])('without a limit when %s', (_, extra) => {
  show(session(extra));
  expect(screen.getByText('Tu tutor no respondió a tiempo. Elige cómo reagendar.')).toBeInTheDocument();
});

it('the tutor reads that they did not answer, and cannot answer an overdue one', () => {
  show(session(), 'tutor');
  expect(screen.getByText('No respondiste a tiempo')).toBeInTheDocument();
  const pending = session({ status: 'Pending', tutorResponse: null, tutorResponseDeadline: '2027-02-10T14:59:00.000Z' });
  expect(sessionAction(pending, { role: 'tutor', userId: 'tut', now: NOW })).toBe('detail');
  expect(sessionAction({ ...pending, tutorResponseDeadline: '2027-02-10T15:30:00.000Z' }, { role: 'tutor', userId: 'tut', now: NOW })).toBe('answer');
});
