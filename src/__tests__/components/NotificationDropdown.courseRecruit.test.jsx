/**
 * NotificationDropdown — the "request this course" notice (F9.2): it is
 * translated from its metadata and opens "Materias" with the course ready to
 * request, for a tutor in either mode.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import NotificationDropdown from '@/app/components/NotificationDropdown/NotificationDropdown';
import { useAuth } from '@/app/context/SecureAuthContext';
import { useNotificationContext } from '@/app/context/NotificationContext';

const en = require('@/lib/i18n/locales/en.json');

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('@/app/services/core/NotificationService', () => ({
  NotificationService: { markAsRead: jest.fn(async () => ({})), markAllAsRead: jest.fn(async () => ({})) },
}));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getSessionById: jest.fn(), getSession: jest.fn() },
}));
jest.mock('@/app/context/NotificationContext', () => ({ useNotificationContext: jest.fn() }));
jest.mock('@/app/components/TutorApprovalModal/TutorApprovalModal', () => () => null);
jest.mock('@/app/components/SessionDetailView/SessionDetailView', () => () => null);

const notice = (metadata) => ({
  id: 'n1',
  type: 'course_recruit_invite',
  message: '3 estudiantes están esperando tutor para Cálculo Integral (MATE1214). Si la puedes dictar, pídela en Materias.',
  isRead: false,
  sessionId: null,
  createdAt: '2026-12-22T15:00:00.000Z',
  metadata,
});

const META = { courseId: 'c-1', courseCode: 'MATE1214', courseName: 'Cálculo Integral', waiting: 3, email: 'ana@uniandes.edu.co' };

function open(isTutor, item) {
  useAuth.mockReturnValue({ user: { isLoggedIn: true, isTutor, uid: 'u1' }, loading: false });
  useNotificationContext.mockReturnValue({ notifications: [item], unreadCount: 1, updateNotifications: jest.fn() });
  render(<NotificationDropdown />);
  fireEvent.click(screen.getByRole('button', { name: /notification/i }));
}

beforeEach(() => jest.clearAllMocks());

it.each([
  ['a tutor', true],
  ['a tutor using the app as a student', false],
])('shows the translated notice and opens Courses with the course chosen, for %s', async (_label, isTutor) => {
  open(isTutor, notice(META));

  expect(screen.getByText(en.notifications.tutor.courseRecruit)).toBeInTheDocument();
  const body = screen.getByText(/3 students are waiting for a tutor for Cálculo Integral \(MATE1214\)/);
  expect(body).toHaveTextContent('We sent the details to ana@uniandes.edu.co.');

  fireEvent.click(body);
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/tutor/materias?pedir=c-1'));
});

it('uses the singular for one student and leaves the email part out when there is none', () => {
  open(true, notice({ ...META, waiting: 1, email: null }));

  const body = screen.getByText(/^1 student is waiting for a tutor for Cálculo Integral/);
  expect(body).not.toHaveTextContent('We sent the details');
});
