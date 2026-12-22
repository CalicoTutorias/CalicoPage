/**
 * Devoluciones: a prepaid package closed with unused hours waits next to the
 * canceled sessions and is recorded with its own id.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RefundsTab from '@/app/home/admin/finanzas/_components/RefundsTab';
import { AdminFinanceService } from '@/app/services/core/AdminFinanceService';

jest.mock('@/lib/i18n', () => {
  const en = require('@/lib/i18n/locales/en.json');
  const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), en) ?? path;
  const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
  const value = { t, locale: 'en', formatCurrency: (n) => `$${n}`, formatDate: (d) => new Date(d).toISOString().slice(0, 10) };
  return { useI18n: () => value };
});
jest.mock('@/app/services/core/AdminFinanceService', () => {
  const AdminFinanceService = { listSessionRefunds: jest.fn(), refundSessionPayment: jest.fn() };
  return { __esModule: true, AdminFinanceService, default: AdminFinanceService };
});
jest.mock('@/app/home/admin/finanzas/_components/TransferFields', () => ({
  __esModule: true,
  default: () => null,
  emptyTransfer: () => ({ accountId: 'acc' }),
  buildTransfer: async () => ({ ok: true, transfer: { accountId: 'acc', paidAt: '2026-12-22T17:00:00.000Z', proofS3Key: 'k' } }),
}));

const person = { student: { name: 'Ana', email: 'ana@x.co' }, tutor: { name: 'Tomás' }, tutorAlreadyPaid: false, viaWompi: true };
const PACKAGE = {
  ...person, packageId: 'k1', amount: 306000, refundMax: 306000, refundDue: 290700, refundPercent: 95, wompiFee: 10482,
  chargedAt: '2026-12-01T17:00:00Z', refundReason: null,
  package: { course: { name: 'Estructuras' }, hours: 8, unusedHours: 8, refundMethod: 'nequi', refundMethodDetails: '300 000 0000' },
};
const SESSION = {
  ...person, paymentId: 'p1', amount: 45000, refundMax: 45000, refundDue: 42750, refundPercent: 95, wompiFee: 2252,
  session: { status: 'Canceled', cancellationRule: 'Early', startTimestamp: '2026-12-10T15:00:00Z', course: { name: 'Cálculo' } },
};

beforeEach(() => {
  jest.clearAllMocks();
  AdminFinanceService.listSessionRefunds.mockResolvedValue({ success: true, pending: [SESSION, PACKAGE], refunded: [], events: [], gmfRate: 0.004 });
  AdminFinanceService.refundSessionPayment.mockResolvedValue({ success: true });
});

const openRow = async (name) => {
  render(<RefundsTab />);
  const row = (await screen.findByText(name)).closest('tr');
  fireEvent.click(within(row).getByRole('button'));
  return row;
};
const confirm = () => fireEvent.click(within(screen.getByRole('alertdialog')).getAllByRole('button').at(-1));

it('says what the package was, where to send the money and how much', async () => {
  const row = await openRow('Estructuras');
  expect(within(row).getByText(/8 h package \(8 unused\), bought on 2026-12-01/)).toBeInTheDocument();
  expect(within(row).getByText('Nequi: 300 000 0000')).toBeInTheDocument();
  expect(within(row).getByText('Package closed')).toBeInTheDocument();
  expect(within(row).getByText('$290700')).toBeInTheDocument();
});

it('records it with the package id and the reason already known', async () => {
  await openRow('Estructuras');
  confirm();
  await waitFor(() => expect(AdminFinanceService.refundSessionPayment).toHaveBeenCalledTimes(1));
  const [body] = AdminFinanceService.refundSessionPayment.mock.calls[0];
  expect(body).toMatchObject({ packageId: 'k1', accountId: 'acc', reason: 'Did not use any hour of the package' });
  expect(body.paymentId).toBeUndefined();
});

it('a session still needs its reason and goes with its payment', async () => {
  await openRow('Cálculo');
  confirm();
  expect(AdminFinanceService.refundSessionPayment).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'canceló' } });
  confirm();
  await waitFor(() => expect(AdminFinanceService.refundSessionPayment).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'p1', reason: 'canceló' })));
});
