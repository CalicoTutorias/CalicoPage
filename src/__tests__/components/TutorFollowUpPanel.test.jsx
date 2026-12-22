/**
 * Personas → Seguimiento (plan F9.1): rejections and cancellations of each
 * tutor in the semester, with who reached the team's rule. Read-only.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TutorFollowUpPanel from '@/app/home/admin/users/_components/TutorFollowUpPanel';
import { AdminService } from '@/app/services/core/AdminService';
import { followUpPeriodRange } from '@/shared/tutors/follow-up';

const en = require('@/lib/i18n/locales/en.json');
const f = en.admin.tutors.followUp;

jest.mock('@/app/services/core/AdminService', () => {
  const AdminService = { getTutorFollowUp: jest.fn() };
  return { __esModule: true, AdminService, default: AdminService };
});

const fill = (str, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), str);

const tutor = (over) => ({
  id: 't', name: 'Tutor', email: 't@uniandes.edu.co', suspended: false, held: 0, rejected: 0, cancelled: 0,
  noShows: null, reasons: [], incidents: [], ...over,
});

const REPORT = {
  success: true,
  period: { key: 'current', label: '2026-2' },
  thresholds: { rejected: 5, cancelledOrNoShow: 3 },
  tutors: [
    tutor({
      id: 'caro',
      name: 'Caro Díaz',
      email: 'caro@uniandes.edu.co',
      held: 4,
      cancelled: 3,
      reasons: ['cancelledOrNoShow'],
      incidents: [
        {
          id: 's1', kind: 'cancelled', viaCalico: true, at: '2026-11-02T15:00:00.000Z',
          startTimestamp: '2026-11-03T15:00:00.000Z', course: { code: 'MATE1214', name: 'Cálculo Integral' },
          reason: 'Se enfermó',
        },
        {
          id: 's2', kind: 'rejected', viaCalico: false, at: '2026-10-01T15:00:00.000Z',
          startTimestamp: '2026-10-02T15:00:00.000Z', course: { code: 'FISI1018', name: 'Física 1' }, reason: null,
        },
      ],
    }),
    tutor({ id: 'beto', name: 'Beto Ruiz', email: 'beto@uniandes.edu.co', cancelled: 1, suspended: true }),
    tutor({ id: 'ana', name: 'Ana Gómez', held: 9 }),
    tutor({ id: 'dani', name: 'Dani Paz' }),
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  AdminService.getTutorFollowUp.mockResolvedValue(REPORT);
});

const rowOf = (name) => screen.getByRole('link', { name }).closest('tr');

it('lists the tutors with rejections or cancellations and flags who reached the rule', async () => {
  render(<TutorFollowUpPanel />);

  await screen.findByRole('link', { name: 'Caro Díaz' });
  expect(AdminService.getTutorFollowUp).toHaveBeenCalledWith('current');

  const caro = rowOf('Caro Díaz');
  expect(within(caro).getByText(f.status.talk)).toBeInTheDocument();
  expect(within(caro).getByText(fill(f.reasons.cancelledOrNoShow, { count: 3, limit: 3 }))).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Caro Díaz' })).toHaveAttribute('href', '/home/admin/users/caro');

  const beto = rowOf('Beto Ruiz');
  expect(within(beto).getByText(f.status.belowLimit)).toBeInTheDocument();
  expect(within(beto).getByText(f.suspended)).toBeInTheDocument();

  // Tutors with nothing to talk about are summed up, not listed.
  expect(screen.queryByRole('link', { name: 'Ana Gómez' })).not.toBeInTheDocument();
  expect(screen.getByText(fill(f.clean_other, { count: 2 }))).toBeInTheDocument();
  expect(screen.getByText(`${fill(f.summary_other, { count: 2 })} ${fill(f.flagged_one, { count: 1 })}`)).toBeInTheDocument();
});

it('says no-shows are not recorded yet instead of showing a zero', async () => {
  render(<TutorFollowUpPanel />);
  const caro = await screen.findByRole('link', { name: 'Caro Díaz' });

  expect(within(caro.closest('tr')).getAllByText(f.noShowsPending).length).toBeGreaterThan(0);
  expect(screen.getByText(f.noShowsNote)).toBeInTheDocument();
});

it('opens the sessions behind the counts', async () => {
  render(<TutorFollowUpPanel />);
  await screen.findByRole('link', { name: 'Caro Díaz' });

  fireEvent.click(within(rowOf('Caro Díaz')).getByRole('button', { name: f.detail.show }));

  const list = screen.getByRole('list');
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(within(list).getByText(f.incident.viaCalico)).toBeInTheDocument();
  expect(within(list).getByText(fill(f.incident.reason, { reason: 'Se enfermó' }))).toBeInTheDocument();
  expect(within(list).getByText(f.incident.rejected)).toBeInTheDocument();
  expect(within(list).getByText(f.incident.noReason)).toBeInTheDocument();
  expect(within(rowOf('Caro Díaz')).getByRole('button', { name: f.detail.hide })).toHaveAttribute('aria-expanded', 'true');
});

it('reloads with the period the admin picks', async () => {
  render(<TutorFollowUpPanel />);
  await screen.findByRole('link', { name: 'Caro Díaz' });

  const previous = fill(f.periods.previous, { label: followUpPeriodRange('previous').label });
  fireEvent.click(screen.getByRole('button', { name: previous }));

  await waitFor(() => expect(AdminService.getTutorFollowUp).toHaveBeenLastCalledWith('previous'));
  fireEvent.click(screen.getByRole('button', { name: f.periods.all }));
  await waitFor(() => expect(AdminService.getTutorFollowUp).toHaveBeenLastCalledWith('all'));
});

it('says all clear when nobody rejected or canceled', async () => {
  AdminService.getTutorFollowUp.mockResolvedValue({ ...REPORT, tutors: [tutor({ id: 'ana', name: 'Ana', held: 3 })] });
  render(<TutorFollowUpPanel />);

  expect(await screen.findByText(f.empty)).toBeInTheDocument();
  expect(screen.getByText(fill(f.clean_one, { count: 1 }))).toBeInTheDocument();
});

it('shows an error when the report fails', async () => {
  AdminService.getTutorFollowUp.mockResolvedValue({ success: false, status: 500 });
  render(<TutorFollowUpPanel />);

  expect(await screen.findByText(f.error)).toBeInTheDocument();
});
