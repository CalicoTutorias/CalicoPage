/** What each person sees when canceling, and what is sent. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CancellationModal from '@/app/components/CancellationModal/CancellationModal';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';

const en = require('@/lib/i18n/locales/en.json');
const m = en.sessionDetails.cancellationModal;

jest.mock('@/app/services/core/TutoringSessionService', () => ({ TutoringSessionService: { cancelSession: jest.fn() } }));

const session = (hours, over = {}) => ({
  id: 's1', status: 'Accepted', tutorId: 'tu', startTimestamp: new Date(Date.now() + hours * 3_600_000).toISOString(),
  course: { name: 'Cálculo' }, tutor: { name: 'Daniela' }, participants: [{ studentId: 'st', student: { name: 'Laura' } }],
  payments: [{ status: 'paid', amount: '45000', refundStatus: 'None' }], ...over,
});
const open = (s, uid = 'st') => render(<CancellationModal isOpen session={s} currentUser={{ uid }} onClose={jest.fn()} onCancellationSuccess={jest.fn()} />);
const next = () => fireEvent.click(screen.getByRole('button', { name: en.common.continue }));
const confirm = () => screen.getByRole('button', { name: m.confirmBtn });

beforeEach(() => {
  jest.clearAllMocks();
  TutoringSessionService.cancelSession.mockResolvedValue({ success: true, session: {} });
});

it('tells the student how much goes back before asking anything, and sends it', async () => {
  open(session(24));
  expect(screen.getByRole('status')).toHaveTextContent(/42.750.*95%.*45.000/);
  next();
  expect(confirm()).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText(m.reasonPlaceholder), { target: { value: 'Parcial' } });
  fireEvent.click(screen.getByLabelText(new RegExp(m.nequi.title)));
  fireEvent.click(confirm());
  await screen.findByText(m.success);
  expect(TutoringSessionService.cancelSession).toHaveBeenCalledWith('s1', { reason: 'Parcial', refundMethod: 'nequi', expectedRefund: 42750 });
});

it('warns at the last hour', () => {
  open(session(0.5));
  expect(screen.getByRole('status')).toHaveTextContent(/less than 1 hour.*20.250.*45%/);
});

it('shows the new figure and asks again when the last hour began meanwhile', async () => {
  TutoringSessionService.cancelSession.mockResolvedValueOnce({ success: false, code: 'REFUND_CHANGED', refund: 20250 });
  open(session(1.01));
  next();
  fireEvent.change(screen.getByPlaceholderText(m.reasonPlaceholder), { target: { value: 'Parcial' } });
  fireEvent.click(screen.getByLabelText(new RegExp(m.nequi.title)));
  fireEvent.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent('20.250');
  fireEvent.click(confirm());
  await waitFor(() => expect(TutoringSessionService.cancelSession).toHaveBeenLastCalledWith('s1', expect.objectContaining({ expectedRefund: 20250 })));
});

it('does not ask for a refund method when nothing was paid', () => {
  open(session(24, { payments: [{ status: 'pending', amount: '45000' }] }));
  expect(screen.getByRole('status')).toHaveTextContent(m.refund.nothingPaid);
  next();
  expect(screen.queryByRole('radio')).toBeNull();
});

it('asks the tutor only for the reason', async () => {
  open(session(24), 'tu');
  expect(screen.queryByRole('status')).toBeNull();
  next();
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText(m.tutorReasonPlaceholder), { target: { value: 'Enfermo' } });
  fireEvent.click(confirm());
  await screen.findByText(m.tutorSuccessMessage);
  expect(TutoringSessionService.cancelSession).toHaveBeenCalledWith('s1', { reason: 'Enfermo' });
});

it('asks only how to refund when the tutor canceled', async () => {
  open(session(24, { status: 'Canceled', cancelledBy: 'tu', payments: [{ status: 'paid', amount: '45000', refundStatus: 'Pending', refundAmount: '45000' }] }));
  expect(screen.getByRole('status')).toHaveTextContent(/45.000/);
  fireEvent.click(screen.getByLabelText(new RegExp(m.useFutureSession.title)));
  fireEvent.click(screen.getByRole('button', { name: m.confirmRefundBtn }));
  await screen.findByText(m.refundSaved);
  expect(TutoringSessionService.cancelSession).toHaveBeenCalledWith('s1', { refundMethod: 'use_future_session' });
});

describe('booked on a prepaid package', () => {
  const PACKAGE = [{ status: 'paid', amount: '40500', refundStatus: 'None', package: { paidAt: '2027-02-01', status: 'ACTIVE' } }];
  const reason = () => fireEvent.change(screen.getByPlaceholderText(m.reasonPlaceholder), { target: { value: 'Parcial' } });

  it('the hours return: no figures and no refund method', async () => {
    open(session(24, { payments: PACKAGE }));
    expect(screen.getByRole('status')).toHaveTextContent(m.package.early);
    next();
    expect(screen.queryByRole('radio')).toBeNull();
    reason();
    fireEvent.click(confirm());
    await screen.findByText(m.package.earlyDone);
    expect(TutoringSessionService.cancelSession).toHaveBeenCalledWith('s1', { reason: 'Parcial', expectHoursReturned: true });
  });

  it('says they are lost, and asks again, when the last hour began meanwhile', async () => {
    TutoringSessionService.cancelSession.mockResolvedValueOnce({ success: false, code: 'HOURS_NOT_RETURNED' });
    open(session(1.01, { payments: PACKAGE }));
    next();
    reason();
    fireEvent.click(confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent(m.errors.HOURS_NOT_RETURNED);
    fireEvent.click(confirm());
    await screen.findByText(m.package.lateDone);
    expect(TutoringSessionService.cancelSession).toHaveBeenLastCalledWith('s1', { reason: 'Parcial' });
  });
});
