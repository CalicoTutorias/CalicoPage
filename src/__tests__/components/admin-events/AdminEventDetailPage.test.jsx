/**
 * Admin event detail — action errors are shown in the ConfirmDialog with an
 * i18n message, never the server's Spanish-only text.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminEventDetailPage from '@/app/home/admin/eventos/[id]/page';
import { AdminEventService } from '@/app/services/core/AdminEventService';
import en from '@/lib/i18n/locales/en.json';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'ev-1' }),
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/app/services/core/AdminEventService', () => {
  const AdminEventService = {
    get: jest.fn(), publish: jest.fn(), cancel: jest.fn(), registrations: jest.fn(), updateTutorPay: jest.fn(),
  };
  return { __esModule: true, AdminEventService, default: AdminEventService };
});

const DRAFT = {
  id: 'ev-1',
  slug: 'repaso-ab12',
  title: 'Repaso parcial',
  description: 'Temas del parcial',
  coverImageUrl: null,
  course: null,
  startsAt: '2026-10-18T23:00:00.000Z',
  endsAt: '2026-10-19T01:00:00.000Z',
  modality: 'Virtual',
  autoMeet: true,
  meetingUrl: null,
  location: null,
  price: 20000,
  earlyBirdSlots: null,
  earlyBirdPercent: null,
  isListed: true,
  status: 'Draft',
  derivedStatus: 'draft',
  tutors: [{ id: 't1', name: 'Ana Tutor' }],
  stats: { confirmed: 0, pending: 0, canceled: 0, responses: 0 },
};

beforeEach(() => {
  jest.clearAllMocks();
  AdminEventService.get.mockResolvedValue({ success: true, event: DRAFT });
  AdminEventService.registrations.mockResolvedValue({ success: true, registrations: [] });
});

// What AdminEventService resolves to when requireAdminUser answers 429 RATE_LIMITED.
const RATE_LIMITED = { success: false, error: null, status: 429 };

it('a 429 while loading shows the rate-limit message instead of the generic load error', async () => {
  AdminEventService.get.mockResolvedValue(RATE_LIMITED);
  render(<AdminEventDetailPage />);

  expect(await screen.findByText(en.admin.events.errors.RATE_LIMITED)).toBeInTheDocument();
  expect(screen.queryByText(en.admin.events.errors.loadEvent)).toBeNull();
});

it('a 429 on an action shows the rate-limit message in the dialog', async () => {
  AdminEventService.publish.mockResolvedValue(RATE_LIMITED);
  render(<AdminEventDetailPage />);
  await screen.findByText('Repaso parcial');

  fireEvent.click(screen.getByRole('button', { name: en.admin.events.actions.publish }));
  const dialog = screen.getByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: en.admin.events.confirm.publish.confirm }));

  expect(await within(dialog).findByText(en.admin.events.errors.RATE_LIMITED)).toBeInTheDocument();
  expect(screen.queryByText('RATE_LIMITED')).toBeNull();
});

it('the cancel dialog and the early-bird line use the singular for one', async () => {
  AdminEventService.get.mockResolvedValue({
    success: true,
    event: {
      ...DRAFT,
      status: 'Published',
      derivedStatus: 'published',
      earlyBirdSlots: 1,
      earlyBirdPercent: 10,
      stats: { confirmed: 1, pending: 0, canceled: 0, responses: 0 },
    },
  });
  render(<AdminEventDetailPage />);

  expect(await screen.findByText(en.admin.events.detail.earlyBirdOne.replace('{percent}', '10'))).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: en.admin.events.actions.cancel }));
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText(en.admin.events.confirm.cancel.bodyOne.replace('{count}', '1'))).toBeInTheDocument();
});

it('publish answered with INVALID_STATE shows the translated "reload" message in the dialog', async () => {
  AdminEventService.publish.mockResolvedValue({
    success: false, code: 'INVALID_STATE', error: 'Solo se puede publicar un borrador', status: 409,
  });
  render(<AdminEventDetailPage />);
  await screen.findByText('Repaso parcial');

  fireEvent.click(screen.getByRole('button', { name: en.admin.events.actions.publish }));
  const dialog = screen.getByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: en.admin.events.confirm.publish.confirm }));

  expect(await within(dialog).findByText(en.admin.events.errors.INVALID_STATE)).toBeInTheDocument();
  expect(screen.queryByText('Solo se puede publicar un borrador')).toBeNull();
  expect(AdminEventService.publish).toHaveBeenCalledWith('ev-1');
});

describe('tutor pay of a finished repaso', () => {
  const FINISHED = {
    ...DRAFT, status: 'Published', derivedStatus: 'finished', tutorMinPayout: 60000, tutorsUnpaid: false,
    stats: { confirmed: 25, pending: 0, canceled: 0, responses: 12 },
  };
  const open = async (event) => {
    AdminEventService.get.mockResolvedValue({ success: true, event });
    render(<AdminEventDetailPage />);
    await screen.findByText('Repaso parcial');
    fireEvent.click(screen.getByRole('button', { name: en.admin.events.actions.tutorPay }));
    return screen.getByRole('alertdialog');
  };
  const confirm = (dialog) => fireEvent.click(
    within(dialog).getByRole('button', { name: en.admin.events.confirm.tutorPay.confirm }),
  );

  it('a finished repaso cannot be edited, but its tutor pay can be corrected', async () => {
    AdminEventService.updateTutorPay.mockResolvedValue({ success: true, event: { ...FINISHED, tutorMinPayout: 180646 } });
    const dialog = await open(FINISHED);
    expect(screen.queryByRole('button', { name: en.admin.events.actions.edit })).toBeNull();

    const field = within(dialog).getByLabelText(en.admin.events.form.fields.tutorMinPayout);
    expect(field).toHaveValue(60000);
    fireEvent.change(field, { target: { value: '180646' } });
    confirm(dialog);

    await waitFor(() => expect(AdminEventService.updateTutorPay).toHaveBeenCalledWith('ev-1', {
      tutorMinPayout: 180646, tutorsUnpaid: false,
    }));
    expect(await screen.findByText(en.admin.events.messages.tutorPaySaved)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('a free repaso asks for the payment per tutor and never sends tutorsUnpaid', async () => {
    AdminEventService.updateTutorPay.mockResolvedValue({ success: true, event: FINISHED });
    const dialog = await open({ ...FINISHED, price: 0, tutorMinPayout: null, tutorsUnpaid: true });
    expect(within(dialog).queryByLabelText(en.admin.events.form.fields.tutorsUnpaid)).toBeNull();

    fireEvent.change(within(dialog).getByLabelText(en.admin.events.form.fields.tutorFreePayout), { target: { value: '80000' } });
    confirm(dialog);

    await waitFor(() => expect(AdminEventService.updateTutorPay).toHaveBeenCalledWith('ev-1', {
      tutorMinPayout: 80000, tutorsUnpaid: false,
    }));
  });

  it('"the tutors don\'t charge" hides the minimum and keeps the stored one', async () => {
    AdminEventService.updateTutorPay.mockResolvedValue({ success: true, event: FINISHED });
    const dialog = await open(FINISHED);

    fireEvent.click(within(dialog).getByLabelText(en.admin.events.form.fields.tutorsUnpaid));
    expect(within(dialog).queryByLabelText(en.admin.events.form.fields.tutorMinPayout)).toBeNull();
    confirm(dialog);

    await waitFor(() => expect(AdminEventService.updateTutorPay).toHaveBeenCalledWith('ev-1', {
      tutorMinPayout: 60000, tutorsUnpaid: true,
    }));
  });

  it('a failed save keeps the dialog open with the error', async () => {
    AdminEventService.updateTutorPay.mockResolvedValue(RATE_LIMITED);
    const dialog = await open(FINISHED);
    confirm(dialog);

    expect(await within(dialog).findByText(en.admin.events.errors.RATE_LIMITED)).toBeInTheDocument();
  });
});

describe('minimum of students', () => {
  const hoursFromNow = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
  const open = async (over = {}) => {
    AdminEventService.get.mockResolvedValue({ success: true, event: {
      ...DRAFT, status: 'Published', derivedStatus: 'published', autoMeet: false, meetingUrl: 'https://zoom.us/j/1',
      startsAt: hoursFromNow(30), endsAt: hoursFromNow(32), minStudents: 11, stats: { ...DRAFT.stats, confirmed: 8 }, ...over,
    } });
    render(<AdminEventDetailPage />);
    await screen.findByText('Repaso parcial');
  };
  const minimum = en.admin.events.detail.minimum;

  it('close to the date: warns and cancels with the reason already written', async () => {
    AdminEventService.cancel.mockResolvedValue({ success: true });
    await open({ stats: { ...DRAFT.stats, confirmed: 8, awaitingApproval: 1 } });

    expect(screen.getByText('It has 8 of the 11 registrants it needs')).toBeInTheDocument();
    expect(screen.getByText('There is 1 registration awaiting approval.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: minimum.cancel }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByRole('textbox')).toHaveValue('It did not reach the minimum of 11 registrants.');
    fireEvent.click(within(dialog).getByRole('button', { name: en.admin.events.confirm.cancel.confirm }));
    await waitFor(() => expect(AdminEventService.cancel).toHaveBeenCalledWith('ev-1', 'It did not reach the minimum of 11 registrants.'));
  });

  it('days before: only informs', async () => {
    await open({ startsAt: hoursFromNow(100), endsAt: hoursFromNow(102) });
    expect(screen.getByText('It has 8 of the 11 registrants it needs')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: minimum.cancel })).toBeNull();
  });

  it.each([['with 11', { stats: { ...DRAFT.stats, confirmed: 11 } }], ['without a minimum', { minStudents: null }]])('says nothing %s', async (_l, over) => {
    await open(over);
    expect(screen.queryByText(/registrants it needs/)).toBeNull();
  });
});
