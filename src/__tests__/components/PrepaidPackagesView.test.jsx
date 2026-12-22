/** Tutorías → Paquetes: what an admin sees of each prepaid package and what they can do. */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PrepaidPackagesView from '@/app/home/admin/tutorias/_components/PrepaidPackagesView';
import { AdminService } from '@/app/services/core/AdminService';

jest.mock('@/lib/i18n', () => {
  const en = require('@/lib/i18n/locales/en.json');
  const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), en) ?? path;
  const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
  const day = (d) => new Date(d).toISOString().slice(0, 10);
  const value = { t, locale: 'en', formatCurrency: (n) => `$${n}`, formatDate: day, formatDateTime: day };
  return { useI18n: () => value };
});
jest.mock('@/app/services/core/AdminService', () => ({
  AdminService: { listPrepaidPackages: jest.fn(), refundPackage: jest.fn(), listPackageTutors: jest.fn(), changePackageTutor: jest.fn() },
}));

const PKG = {
  id: 'k1', status: 'ACTIVE', closeReason: null, refund: null, remainingMinutes: 300, hours: 8, amount: 306000, refundable: 191250,
  forfeitedAmount: 0, paidAt: '2026-12-01T17:00:00Z', lastDay: '2027-06-30T17:00:00Z', closedAt: null, openSessions: [],
  blocked: { refund: null, tutor: null },
  student: { id: 's1', name: 'Ana', email: 'ana@x.co' }, tutor: { id: 't1', name: 'Tomás' }, course: { id: 'c1', name: 'Estructuras' },
};
const show = async (...packages) => {
  AdminService.listPrepaidPackages.mockResolvedValue({ success: true, items: packages, total: packages.length });
  render(<PrepaidPackagesView />);
  await screen.findAllByText('Ana');
};
const dialog = () => screen.getByRole('alertdialog');
const press = (name, scope = screen) => fireEvent.click(scope.getByRole('button', { name }));

beforeEach(() => jest.clearAllMocks());

it('opens on the active packages with the hours left', async () => {
  await show(PKG);
  expect(AdminService.listPrepaidPackages).toHaveBeenCalledWith({ status: 'ACTIVE', search: '', limit: 25, offset: 0 });
  expect(screen.getByText('5 of 8 h left to book')).toBeInTheDocument();
  expect(screen.getByText('Valid until 2027-06-30')).toBeInTheDocument();
});

it('refunds the hours left only with a reason, and reloads', async () => {
  AdminService.refundPackage.mockResolvedValue({ success: true });
  await show(PKG);
  press('Refund the money');
  expect(within(dialog()).getByText(/they get \$191250 back, 100% of the 5 h/)).toBeInTheDocument();
  press('Close and refund');
  expect(await screen.findByText('Write the reason.')).toBeInTheDocument();
  expect(AdminService.refundPackage).not.toHaveBeenCalled();
  fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: ' El tutor se fue ' } });
  expect(screen.queryByText('Write the reason.')).not.toBeInTheDocument();
  press('Close and refund');
  expect(await screen.findByRole('status')).toHaveTextContent('$191250 must be refunded to Ana');
  expect(AdminService.refundPackage).toHaveBeenCalledWith('k1', 'El tutor se fue');
  await waitFor(() => expect(AdminService.listPrepaidPackages).toHaveBeenCalledTimes(2));
});

it('gives the hours to another tutor, never to one who declined packages', async () => {
  AdminService.listPackageTutors.mockResolvedValue({ success: true, candidates: [
    { id: 't2', name: 'Beto', acceptsPackages: true }, { id: 't3', name: 'Caro', acceptsPackages: false },
  ] });
  AdminService.changePackageTutor.mockResolvedValueOnce({ success: false, error: 'PACKAGE_HAS_SESSIONS' }).mockResolvedValue({ success: true });
  await show(PKG);
  press('Change tutor');
  const select = await screen.findByRole('combobox');
  expect(within(select).getByRole('option', { name: 'Caro (does not accept packages)' })).toBeDisabled();
  fireEvent.change(select, { target: { value: 't2' } });
  press('Change tutor', within(dialog()));
  expect(await screen.findByText(/still has booked sessions/)).toBeInTheDocument();
  press('Change tutor', within(dialog()));
  expect(await screen.findByRole('status')).toHaveTextContent("Ana's 5 h are now with Beto");
  expect(AdminService.changePackageTutor).toHaveBeenLastCalledWith('k1', 't2');
});

it('with booked sessions it says which ones and hides the actions', async () => {
  await show({ ...PKG, openSessions: [{ id: 'x', startTimestamp: '2026-12-28T15:00:00Z', ended: false }], blocked: { refund: 'PACKAGE_HAS_SESSIONS', tutor: 'PACKAGE_HAS_SESSIONS' } });
  expect(screen.getByText('2026-12-28')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'See their sessions' })).toHaveAttribute('href', '/home/admin/tutorias?search=ana%40x.co');
  expect(screen.queryByRole('button', { name: 'Refund the money' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Change tutor' })).not.toBeInTheDocument();
});

it('says what happened to the money of the closed ones', async () => {
  const closed = { ...PKG, status: 'CLOSED', closedAt: '2026-12-20T17:00:00Z', blocked: { refund: 'PACKAGE_CLOSED', tutor: 'PACKAGE_CLOSED' } };
  await show(
    { ...closed, refund: { status: 'Pending', amount: 191250 } },
    { ...closed, id: 'k2', refund: { status: 'Refunded', amount: 100 } },
    { ...closed, id: 'k3', forfeitedAmount: 81000 },
  );
  expect(screen.getByText('$191250 must be refunded.', { exact: false })).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Go to Refunds' })).toHaveLength(1);
  expect(screen.getByText('$100 was refunded.', { exact: false })).toBeInTheDocument();
  expect(screen.getByText(/\$81000 stayed with Calico/)).toBeInTheDocument();
  expect(screen.getAllByText('Used 3 of 8 h')).toHaveLength(3);
});
