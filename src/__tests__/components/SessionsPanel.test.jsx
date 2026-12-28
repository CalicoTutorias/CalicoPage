/**
 * SessionsPanel — the Today / Upcoming / History box of the tutor and student
 * homes: a session in progress keeps its Meet button on the row, a click on the
 * row opens the session detail, and a past session the student has not reviewed
 * offers to rate it right there.
 */

import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import SessionsPanel from '@/app/components/SessionsPanel/SessionsPanel';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';

jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getTutorSessions: jest.fn(), getStudentSessions: jest.fn() },
}));
jest.mock('@/app/context/SecureAuthContext', () => ({
  useAuth: () => ({ user: { uid: 'student-1' } }),
}));
jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    t: (key, vars) => (vars?.count != null ? `${key}:${vars.count}` : key),
    locale: 'es',
    formatDate: () => 'mié 11 nov',
  }),
}));
jest.mock('@/app/components/SessionDetailView/SessionDetailView', () => function SessionDetailMock({ session }) {
  return <div data-testid="detail">{session.id}</div>;
});

const MINUTE = 60_000;

// The panel groups sessions by the local day, so the tests pin the clock
// (only Date: the panel's refresh interval and RTL's polling stay real).
// Without this a run between 00:00 and 00:10 put the "started 10 minutes
// ago" session on the previous day.
const MIDDAY = new Date(2026, 10, 11, 11, 30);
const ONLY_DATE = {
  doNotFake: [
    'nextTick', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval',
    'setTimeout', 'clearTimeout', 'queueMicrotask', 'requestAnimationFrame',
    'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime',
  ],
};

function session(id, startOffsetMin, { minutes = 60, status = 'Accepted', course = 'Cálculo', reviews = [] } = {}) {
  const start = new Date(Date.now() + startOffsetMin * MINUTE);
  return {
    id,
    status,
    startTimestamp: start.toISOString(),
    endTimestamp: new Date(start.getTime() + minutes * MINUTE).toISOString(),
    googleMeetLink: `https://meet.google.com/${id}`,
    course: { name: course },
    tutor: { name: 'Laura Tutora' },
    participants: [{ student: { name: 'Ana' } }],
    reviews,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ ...ONLY_DATE, now: MIDDAY });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('tutor', () => {
  it('keeps the Meet button on a session in progress and opens the detail on click', async () => {
    TutoringSessionService.getTutorSessions.mockResolvedValue([session('live', -10, { course: 'Física' })]);

    render(<SessionsPanel role="tutor" />);

    const join = await screen.findByRole('link', { name: /sessionsPanel.joinMeet/ });
    expect(join).toHaveAttribute('href', 'https://meet.google.com/live');
    expect(screen.getByText('sessionsPanel.phase.live')).toBeInTheDocument();
    expect(screen.getByText(/sessionsPanel.student/)).toHaveTextContent('Ana');

    fireEvent.click(screen.getByRole('button', { name: 'sessionsPanel.openDetail' }));
    expect(screen.getByTestId('detail')).toHaveTextContent('live');
  });

  it('keeps a session that crosses midnight in Today with its Meet button', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 0, 5));
    TutoringSessionService.getTutorSessions.mockResolvedValue([session('late', -10, { course: 'Física' })]);

    render(<SessionsPanel role="tutor" />);

    const join = await screen.findByRole('link', { name: /sessionsPanel.joinMeet/ });
    expect(join).toHaveAttribute('href', 'https://meet.google.com/late');
    expect(screen.getByRole('radio', { name: /sessionsPanel.tabs.today/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('sessionsPanel.phase.live')).toBeInTheDocument();
  });

  it('switches to the history tab and lists past sessions there', async () => {
    TutoringSessionService.getTutorSessions.mockResolvedValue([session('old', -3 * 24 * 60, { course: 'Álgebra' })]);

    render(<SessionsPanel role="tutor" />);

    fireEvent.click(await screen.findByRole('radio', { name: /sessionsPanel.tabs.history/ }));

    expect(screen.getByText('Álgebra')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /joinMeet/ })).not.toBeInTheDocument();
  });
});

describe('student', () => {
  it('loads the student sessions and shows the tutor on each row', async () => {
    TutoringSessionService.getStudentSessions.mockResolvedValue([session('soon', 5)]);

    render(<SessionsPanel role="student" />);

    expect(await screen.findByText(/sessionsPanel.tutor/)).toHaveTextContent('Laura Tutora');
    expect(TutoringSessionService.getTutorSessions).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /sessionsPanel.joinMeet/ })).toBeInTheDocument();
  });

  it('asks to rate a past session the student has not reviewed, and not one already reviewed', async () => {
    TutoringSessionService.getStudentSessions.mockResolvedValue([
      session('pending-review', -3 * 24 * 60, { course: 'Sin reseña' }),
      session('reviewed', -4 * 24 * 60, {
        course: 'Con reseña',
        reviews: [{ studentId: 'student-1', status: 'done' }],
      }),
    ]);

    render(<SessionsPanel role="student" />);
    fireEvent.click(await screen.findByRole('radio', { name: /sessionsPanel.tabs.history/ }));

    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0]).getByRole('button', { name: 'sessionsPanel.actions.rate' })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole('button', { name: 'sessionsPanel.actions.rate' })).not.toBeInTheDocument();
  });
});
