/**
 * "Mis sesiones" (student and tutor): tutoring sessions and events in one list
 * by date, tabs and filters in the address, a source that fails, and the
 * action of each card.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import MySessions from '@/app/components/MySessions/MySessions';
import TutorEventosPage from '@/app/tutor/eventos/page';
import { EventService } from '@/app/services/core/EventService';
import { SessionRescheduleService } from '@/app/services/core/SessionRescheduleService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';

const mockRedirect = jest.fn();
jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = require('react');
  // As in Next: useSearchParams follows history.replaceState.
  const subscribe = (notify) => {
    const original = window.history.replaceState;
    window.history.replaceState = (...args) => { original.apply(window.history, args); notify(); };
    return () => { window.history.replaceState = original; };
  };
  return {
    redirect: (...args) => mockRedirect(...args),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  };
});
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { listMine: jest.fn() },
}));
jest.mock('@/app/services/core/EventService', () => ({
  EventService: { getMyEvents: jest.fn(), getTutorEvents: jest.fn() },
}));
jest.mock('@/app/services/core/SessionRescheduleService', () => ({ SessionRescheduleService: { listMine: jest.fn() } }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: { uid: 'stu-1' } }) }));
jest.mock('@/app/components/SessionDetailView/SessionDetailView', () => function Detail({ session, onClose }) {
  return <button type="button" onClick={onClose}>{`detail-${session.id}`}</button>;
});
jest.mock('@/app/components/ReviewModal/ReviewModal', () => function Review({ session, onClose }) {
  return <button type="button" onClick={onClose}>{`review-${session.id}`}</button>;
});
jest.mock('@/app/components/CancellationModal/CancellationModal', () => function Cancel({ session }) {
  return <p>{`refund-${session.id}`}</p>;
});

const HOUR = 3_600_000;
const at = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const session = (id, start, extra = {}) => ({
  id, tutorId: 'tut-1', status: 'Accepted', startTimestamp: at(start), endTimestamp: at(start + 1),
  course: { id: `c-${id}`, name: `Materia ${id}` }, tutor: { name: 'Ana' },
  participants: [{ studentId: 'stu-1', student: { name: 'Beto' } }], payments: [], reviews: [], ...extra,
});
const event = (id, start, extra = {}) => ({
  id, slug: id, title: `Evento ${id}`, startsAt: at(start), endsAt: at(start + 1), modality: 'Virtual', status: 'Published', confirmedCount: 1, ...extra,
});
const registered = (e) => ({ id: `r-${e.id}`, status: 'Confirmed', event: e });

const given = ({ sessions = [], events = [], changes = [] }) => {
  TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions });
  EventService.getMyEvents.mockResolvedValue({ success: true, registrations: events.map(registered) });
  EventService.getTutorEvents.mockResolvedValue({ success: true, events });
  SessionRescheduleService.listMine.mockResolvedValue(changes);
};
const rows = async () => within(await screen.findByRole('list', { name: 'Sessions' })).getAllByRole('listitem');

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/home/history');
});

it('lists sessions and events together by date, and an accepted session that is over as past', async () => {
  given({
    sessions: [session('late', 72), session('soon', 24), session('over', -24)],
    events: [event('between', 48), event('old', -48)],
  });
  render(<MySessions role="student" />);

  expect((await rows()).map((li) => li.textContent)).toEqual([
    expect.stringContaining('Materia soon'), expect.stringContaining('Evento between'), expect.stringContaining('Materia late'),
  ]);

  fireEvent.click(screen.getByRole('radio', { name: /Past 2/ }));
  const past = await rows();
  expect(past[0]).toHaveTextContent('Materia over');
  expect(past[0]).toHaveTextContent('Ended');
  expect(past[1]).toHaveTextContent('Evento old');
  expect(window.location.search).toBe('?estado=pasadas');
});

it('reads the filters of the address, writes them there and clears them', async () => {
  window.history.replaceState(null, '', '/home/history?tipo=eventos');
  given({ sessions: [session('a', 24)], events: [event('b', 48, { course: { id: 'c-a', name: 'Materia a' } })] });
  render(<MySessions role="student" />);

  expect(await rows()).toHaveLength(1);
  expect(screen.getByLabelText('Show')).toHaveValue('events');

  fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } });
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'c-a' } });
  expect(await rows()).toHaveLength(2);
  expect(window.location.search).toBe('?materia=c-a');

  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2099-01-01' } });
  expect(await screen.findByText('No sessions match those filters')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(await rows()).toHaveLength(2);
  expect(window.location.search).toBe('');
});

it('ignores a subject of the address that is not in the list', async () => {
  window.history.replaceState(null, '', '/home/history?materia=other&estado=nope&desde=x');
  given({ sessions: [session('a', 24)] });
  render(<MySessions role="student" />);
  expect(await rows()).toHaveLength(1);
});

it.each([
  ['sessions', /could not load your tutoring sessions/i, 'Evento e'],
  ['events', /could not load your events/i, 'Materia s'],
])('shows what did arrive, and a notice, when the %s fail', async (failing, notice, shown) => {
  given({ sessions: [session('s', 24)], events: [event('e', 24)] });
  if (failing === 'sessions') TutoringSessionService.listMine.mockResolvedValue({ success: false, sessions: [] });
  else EventService.getMyEvents.mockRejectedValue(new Error('down'));
  render(<MySessions role="student" />);

  expect(await screen.findByRole('alert')).toHaveTextContent(notice);
  const list = await rows();
  expect(list).toHaveLength(1);
  expect(list[0]).toHaveTextContent(shown);
});

it('does not say there are no sessions when nothing could be loaded, and retries', async () => {
  given({});
  TutoringSessionService.listMine.mockResolvedValueOnce({ success: false, sessions: [] });
  EventService.getMyEvents.mockResolvedValueOnce({ success: false });
  render(<MySessions role="student" />);

  expect(await screen.findByRole('alert')).toHaveTextContent('We could not load your sessions.');
  expect(screen.queryByText('You have no upcoming sessions')).not.toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
  expect(await screen.findByText('You have no upcoming sessions')).toBeInTheDocument();
});

it('student: points to a refund to choose, rates, and reads the list again after it', async () => {
  given({
    sessions: [
      session('refund', -24, { status: 'Canceled', cancelledBy: 'tut-1', payments: [{ status: 'paid', amount: 45000 }] }),
      session('rate', -48),
      session('moved', 24),
    ],
    changes: [{ sessionId: 'moved' }],
  });
  render(<MySessions role="student" />);

  fireEvent.click(await screen.findByRole('button', { name: 'Answer time change' }));
  fireEvent.click(screen.getByText('detail-moved'));

  fireEvent.click(screen.getByRole('radio', { name: /Past/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Rate' }));
  const calls = TutoringSessionService.listMine.mock.calls.length;
  fireEvent.click(screen.getByText('review-rate'));
  await waitFor(() => expect(TutoringSessionService.listMine).toHaveBeenCalledTimes(calls + 1));

  fireEvent.click(screen.getByRole('button', { name: 'See canceled' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Choose refund' }));
  expect(screen.getByText('refund-refund')).toBeInTheDocument();
});

it('tutor: loads their own lists, and answers a request in its detail', async () => {
  given({ sessions: [session('p', 24, { status: 'Pending' })], events: [event('mine', 48)] });
  render(<MySessions role="tutor" />);

  expect(await rows()).toHaveLength(2);
  expect(TutoringSessionService.listMine).toHaveBeenCalledWith('tutor');
  expect(EventService.getMyEvents).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Confirm or decline' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'detail-p' })); });
  expect(TutoringSessionService.listMine).toHaveBeenCalledTimes(2);
});

it('student: what the tutor declined stays among the coming ones, with the way to book it again', async () => {
  const declined = { status: 'Rejected', payments: [{ status: 'paid', amount: 45000, studentId: 'stu-1' }] };
  given({ sessions: [session('d', 24, declined), session('r', 48, { ...declined, rebookedTo: { id: 'new' } })] });
  render(<MySessions role="student" />);

  expect(await rows()).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Rebook session' })).toHaveAttribute('href', '/sessions/d/reagendar');
  expect(screen.getByText('Tutor unavailable')).toBeInTheDocument();
  expect(screen.getByText(/another tutor or another time/)).toBeInTheDocument();
});

it('the old page of the tutor events leads to the section with the events filter', () => {
  TutorEventosPage();
  expect(mockRedirect).toHaveBeenCalledWith('/tutor/mis-tutorias?tipo=eventos');
});
