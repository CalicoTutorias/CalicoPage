/**
 * Tutorías → detalle → Cancelar: the admin says who asked for the
 * cancellation (plan F9.1). "El tutor" charges it to the tutor (Personas →
 * Seguimiento); Calico is the default.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SessionDetailPanel from '@/app/home/admin/tutorias/_components/SessionDetailPanel';
import { AdminService } from '@/app/services/core/AdminService';

const en = require('@/lib/i18n/locales/en.json');
const c = en.admin.sessions.detail.cancel;

jest.mock('@/app/services/core/AdminService', () => {
  const AdminService = {
    getSessionDetail: jest.fn(),
    getSessionChat: jest.fn(async () => ({ success: true, deletesAt: '2027-01-31T00:00:00.000Z', messages: [] })),
    cancelSession: jest.fn(),
  };
  return { __esModule: true, AdminService, default: AdminService };
});
// Material has its own fetch; it does not matter here.
jest.mock('@/app/components/SessionMaterials/SessionMaterials', () => () => null);

const SESSION = {
  id: 'session-1',
  status: 'Accepted',
  sessionType: 'Individual',
  source: 'Platform',
  locationType: 'Virtual',
  startTimestamp: '2027-02-10T20:00:00.000Z',
  endTimestamp: '2027-02-10T21:00:00.000Z',
  createdAt: '2027-02-01T20:00:00.000Z',
  course: { id: 'c1', code: 'MATE1214', name: 'Cálculo Integral' },
  tutor: { id: 'tutor-1', name: 'Daniela Ruiz', email: 'daniela@uniandes.edu.co' },
  students: [{ id: 'st-1', name: 'Laura', email: 'laura@uniandes.edu.co' }],
  topicsToReview: null,
  notes: null,
  meetLink: null,
  hasCalendarEvent: false,
  attachments: [],
  group: null,
  payments: [],
  cancellation: null,
  reassign: { allowed: false, blocker: 'SESSION_ENDED' },
  cancel: { allowed: true, blocker: null },
  reschedule: { allowed: false, blocker: 'SESSION_NOT_RESCHEDULABLE' },
};

beforeEach(() => {
  jest.clearAllMocks();
  AdminService.getSessionDetail.mockResolvedValue({ success: true, session: SESSION });
  AdminService.cancelSession.mockResolvedValue({
    success: true, session: { ...SESSION, status: 'Canceled' }, calendar: 'none', emailsSent: 2, emailsFailed: 0, refundPending: false,
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => window.confirm.mockRestore());

async function openCancelForm() {
  render(<SessionDetailPanel sessionId="session-1" />);
  fireEvent.click(await screen.findByRole('button', { name: c.open }));
  fireEvent.change(screen.getByPlaceholderText(c.reasonPlaceholder), { target: { value: 'La tutora se enfermó' } });
}

it('asks who requested it, with Calico chosen by default', async () => {
  await openCancelForm();

  expect(screen.getByRole('group', { name: c.requestedBy.label })).toBeInTheDocument();
  expect(screen.getByLabelText(c.requestedBy.calico)).toBeChecked();
  expect(screen.getByLabelText('The tutor (Daniela Ruiz)')).not.toBeChecked();
  expect(screen.getByText(c.requestedBy.hint.calico)).toBeInTheDocument();
});

it('sends Calico when the admin leaves the default', async () => {
  await openCancelForm();
  fireEvent.click(screen.getByRole('button', { name: c.submit }));

  await waitFor(() => expect(AdminService.cancelSession).toHaveBeenCalledWith('session-1', {
    reason: 'La tutora se enfermó', requestedBy: 'calico',
  }));
});

it('charges it to the tutor when the admin says the tutor asked', async () => {
  await openCancelForm();
  fireEvent.click(screen.getByLabelText('The tutor (Daniela Ruiz)'));

  expect(screen.getByText(c.requestedBy.hint.tutor)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: c.submit }));

  await waitFor(() => expect(AdminService.cancelSession).toHaveBeenCalledWith('session-1', {
    reason: 'La tutora se enfermó', requestedBy: 'tutor',
  }));
});

it('shows the INVALID_REQUESTER message from the API', async () => {
  AdminService.cancelSession.mockResolvedValue({ success: false, status: 422, error: 'INVALID_REQUESTER' });
  await openCancelForm();
  fireEvent.click(screen.getByRole('button', { name: c.submit }));

  expect(await screen.findByRole('alert')).toHaveTextContent(c.errors.INVALID_REQUESTER);
});
