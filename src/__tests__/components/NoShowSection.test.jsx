/**
 * "No llegó" in the admin session detail (plan F7-A): the four decisions with
 * their money, the confirmation, the new time in Bogotá and the history.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import NoShowSection from '@/app/home/admin/tutorias/_components/NoShowSection';
import { AdminService } from '@/app/services/core/AdminService';

const es = require('@/lib/i18n/locales/es.json').admin.sessions.detail.noShow;

// setupTests replaces it with an English double without formatDateTime.
jest.unmock('@/lib/i18n');
jest.mock('@/app/services/core/AdminService', () => {
  const AdminService = { decideNoShow: jest.fn() };
  return { __esModule: true, AdminService, default: AdminService };
});

const OPEN = {
  id: 'r1',
  absentParty: 'Student',
  reportedBy: 'Ana Tutora',
  createdAt: '2027-02-01T20:20:00.000Z',
  note: 'Esperé 20 minutos',
  outcomes: ['studentAbsent', 'tutorRefund', 'tutorReschedule', 'dismiss'],
  studentAbsentTutorAmount: 21374,
  tutorAlreadyPaid: false,
};
const sessionWith = (noShow) => ({ id: 'ses-1', tutor: { name: 'Ana Tutora' }, noShow });

function show(props) {
  window.localStorage.setItem('locale', 'es');
  const onDecided = jest.fn();
  const view = render(<I18nProvider initialLocale="es"><NoShowSection onDecided={onDecided} {...props} /></I18nProvider>);
  return { onDecided, ...view };
}
const pick = (key) => fireEvent.click(screen.getByLabelText(new RegExp(`^${es.outcomes[key].label}`)));
const submit = () => screen.getByRole('button', { name: es.submit });

beforeEach(() => {
  jest.clearAllMocks();
  window.confirm = jest.fn(() => true);
  AdminService.decideNoShow.mockResolvedValue({ success: true, status: 200, session: { id: 'ses-1' } });
});

describe('an open report', () => {
  it('shows who reported it, the note, the money and nothing chosen', () => {
    const { container } = show({ session: sessionWith({ open: OPEN, decided: [] }) });
    expect(screen.getByText(/Ana Tutora \(tutor\) reportó que no llegó el estudiante/)).toBeInTheDocument();
    expect(screen.getByText('Nota: Esperé 20 minutos')).toBeInTheDocument();
    expect(container).toHaveTextContent(/El tutor recibe \$\s?21\.374/);
    expect(container).toHaveTextContent('la comisión es 30%');
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    screen.getAllByRole('radio').forEach((radio) => expect(radio).not.toBeChecked());
    expect(submit()).toBeDisabled();
  });

  it('asks for confirmation with the consequence, then sends the decision', async () => {
    const { onDecided } = show({ session: sessionWith({ open: OPEN, decided: [] }) });
    pick('studentAbsent');
    fireEvent.change(screen.getByLabelText(es.noteLabel), { target: { value: ' Hablé con ambos ' } });
    fireEvent.click(submit());
    await waitFor(() => expect(onDecided).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'studentAbsent' })));
    expect(window.confirm.mock.calls[0][0]).toMatch(/Ana Tutora recibe \$\s?21\.374/);
    expect(AdminService.decideNoShow).toHaveBeenCalledWith('ses-1', { outcome: 'studentAbsent', note: 'Hablé con ambos' });
  });

  it('booked on a prepaid package: hours and full pay, no 30 %', () => {
    const { container } = show({ session: sessionWith({ open: { ...OPEN, fromPackage: true, studentAbsentTutorAmount: 32400 }, decided: [] }) });
    expect(container).toHaveTextContent(/pierde esas horas de su paquete y el tutor recibe \$\s?32\.400/);
    expect(container).not.toHaveTextContent('la comisión es 30%');
    pick('tutorRefund');
    fireEvent.click(submit());
    expect(window.confirm.mock.calls[0][0]).toContain('las horas vuelven al paquete');
  });

  it('sends nothing when the admin says no', () => {
    window.confirm.mockReturnValue(false);
    show({ session: sessionWith({ open: OPEN, decided: [] }) });
    pick('tutorRefund');
    fireEvent.click(submit());
    expect(AdminService.decideNoShow).not.toHaveBeenCalled();
  });

  it('reschedules only with a date and a time, read as Bogotá time', async () => {
    show({ session: sessionWith({ open: OPEN, decided: [] }) });
    expect(screen.queryByLabelText(es.dateLabel)).not.toBeInTheDocument();
    pick('tutorReschedule');
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(es.dateLabel), { target: { value: '2027-02-03' } });
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(es.timeLabel), { target: { value: '15:00' } });
    fireEvent.click(submit());
    await waitFor(() => expect(AdminService.decideNoShow).toHaveBeenCalledWith('ses-1', {
      outcome: 'tutorReschedule', startTimestamp: '2027-02-03T20:00:00.000Z',
    }));
    expect(window.confirm.mock.calls[0][0]).toMatch(/3:00/);
  });

  it('drops the new time when the admin changes the decision', async () => {
    show({ session: sessionWith({ open: OPEN, decided: [] }) });
    pick('tutorReschedule');
    fireEvent.change(screen.getByLabelText(es.dateLabel), { target: { value: '2027-02-03' } });
    fireEvent.change(screen.getByLabelText(es.timeLabel), { target: { value: '15:00' } });
    pick('dismiss');
    fireEvent.click(submit());
    await waitFor(() => expect(AdminService.decideNoShow).toHaveBeenCalledWith('ses-1', { outcome: 'dismiss' }));
  });

  it.each([
    [{ status: 409, error: 'SESSION_CONFLICT' }, 'SESSION_CONFLICT'],
    [{ status: 429 }, 'RATE_LIMITED'],
    [{ status: 500, error: 'Internal server error' }, 'generic'],
  ])('explains the error %j', async (res, key) => {
    AdminService.decideNoShow.mockResolvedValue({ success: false, ...res });
    const { onDecided } = show({ session: sessionWith({ open: OPEN, decided: [] }) });
    pick('tutorRefund');
    fireEvent.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(es.errors[key]);
    expect(onDecided).not.toHaveBeenCalled();
    expect(submit()).toBeEnabled();
  });

  it('only lets the report be closed when the tutor was already paid', () => {
    show({ session: sessionWith({ open: { ...OPEN, tutorAlreadyPaid: true }, decided: [] }) });
    expect(screen.getByText(es.alreadyPaid)).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByLabelText(new RegExp(`^${es.outcomes.dismiss.label}`))).toBeInTheDocument();
  });
});

describe('after the decision', () => {
  it('says what is left to do by hand', () => {
    show({
      session: sessionWith({ open: null, decided: [] }),
      outcome: { outcome: 'tutorRefund', calendar: 'failed', emailsFailed: 2, refundPending: true },
    });
    expect(screen.getByText(es.done.tutorRefund)).toBeInTheDocument();
    expect(screen.getByText(es.calendarFailed)).toBeInTheDocument();
    expect(screen.getByText(es.emailsFailed.replace('{count}', '2'))).toBeInTheDocument();
    expect(screen.getByText(es.refundPending)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('keeps the history with who decided and the state of the 30 %', () => {
    const decided = (id, over) => ({
      id, status: 'Confirmed', sessionStart: '2027-02-01T20:00:00.000Z', decidedAt: '2027-02-02T14:00:00.000Z',
      decidedBy: 'Felipe', penalty: null, decisionNote: null, ...over,
    });
    const { container } = show({
      session: sessionWith({
        open: null,
        decided: [
          decided('a', { resolution: 'Refund', penalty: { charged: true, amount: 4500 } }),
          decided('b', { resolution: 'Refund', penalty: { charged: false }, decisionNote: 'Se quedó dormido' }),
          decided('e', { resolution: 'Reschedule' }),
          decided('c', { status: 'Dismissed', resolution: null }),
          decided('d', { resolution: 'Split' }),
        ],
      }),
    });
    Object.entries({ Refund: 2, Reschedule: 1, Dismissed: 1, Split: 1 }).forEach(([key, count]) => (
      expect(screen.getAllByText(es.history[key])).toHaveLength(count)
    ));
    expect(container).toHaveTextContent(/30% ya cobrada en su siguiente tutoría: \$\s?4\.500 menos/);
    expect(container).toHaveTextContent('Comisión del 30% pendiente');
    expect(screen.getByText('Nota: Se quedó dormido')).toBeInTheDocument();
    expect(screen.getAllByText(/decidió Felipe/)).toHaveLength(5);
  });
});
