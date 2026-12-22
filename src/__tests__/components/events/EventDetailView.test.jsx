/**
 * EventDetailView — CTA state machine, anonymous "register" hand-off through
 * login, meeting link visibility, auto-open on ?inscribir=1, and the free and
 * paid registration flows.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import EventDetailView, { ctaState } from '@/app/eventos/[slug]/EventDetailView';
import { EventService } from '@/app/services/core/EventService';
import { savePendingBooking, clearPendingBooking } from '@/app/services/utils/pendingBooking';
import { loadWompiScript, createWompiWidget, openWompiCheckout } from '@/app/services/utils/wompiCheckout';
import { useAuth } from '@/app/context/SecureAuthContext';
import { UserService } from '@/app/services/core/UserService';

const mockPush = jest.fn();
let mockSearch = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useSearchParams: () => mockSearch,
}));

jest.mock('@/app/services/core/EventService', () => {
  const EventService = {
    getBySlug: jest.fn(),
    register: jest.fn(),
    startCheckout: jest.fn(),
    confirmPayment: jest.fn(),
    cancelRegistration: jest.fn(),
    submitSurvey: jest.fn(),
    claimAttendance: jest.fn(),
    listMaterials: jest.fn(),
    getMaterialDownloadUrl: jest.fn(),
    rateMaterials: jest.fn(),
    // The results block of an ended event; its own behaviour is not under test here.
    getResults: jest.fn(() => Promise.resolve({ success: true, ended: false, results: null, comments: [] })),
  };
  return { __esModule: true, EventService, default: EventService };
});

jest.mock('@/app/services/core/UserService', () => {
  const UserService = { updateUser: jest.fn() };
  return { __esModule: true, UserService, default: UserService };
});

jest.mock('@/app/services/utils/pendingBooking', () => ({
  savePendingBooking: jest.fn(),
  clearPendingBooking: jest.fn(),
}));

jest.mock('@/app/services/utils/wompiCheckout', () => ({
  loadWompiScript: jest.fn(),
  createWompiWidget: jest.fn(),
  openWompiCheckout: jest.fn(),
  waitForWompi: jest.fn(async () => true),
}));

const SLUG = 'repaso-calculo-ab12';

const baseEvent = {
  id: 'e1',
  slug: SLUG,
  title: 'Repaso de Cálculo',
  description: 'Línea 1\nLínea 2',
  coverImageUrl: null,
  startsAt: '2026-10-10T23:00:00.000Z',
  endsAt: '2026-10-11T01:00:00.000Z',
  modality: 'Virtual',
  location: null,
  price: 0,
  earlyBird: null,
  status: 'Published',
  isListed: true,
  registrationOpen: true,
  hasEnded: false,
  course: { id: 'c1', name: 'Cálculo Diferencial', code: 'MATE1203' },
  tutors: [{ id: 't1', name: 'Ana Pérez', profilePictureUrl: null, rating: 4.8, numReview: 12 }],
};

const confirmedRegistration = {
  status: 'Confirmed',
  earlyBird: false,
  finalAmount: 0,
  confirmedAt: '2026-10-01T00:00:00.000Z',
  canCancel: true,
  refundable: false,
  surveyStatus: 'none',
  meetingUrl: 'https://meet.google.com/abc-defg-hij',
};

function mockEvent(event = baseEvent, myRegistration = null) {
  EventService.getBySlug.mockResolvedValue({ success: true, event, myRegistration });
}

function loggedIn(isLoggedIn) {
  useAuth.mockReturnValue({ user: { isLoggedIn, name: 'Test', email: 't@example.com' }, loading: false });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch = new URLSearchParams();
  loggedIn(true);
  window.WidgetCheckout = function WidgetCheckout() {};
});

describe('ctaState', () => {
  const ev = (o = {}) => ({ status: 'Published', registrationOpen: true, hasEnded: false, ...o });
  const reg = (o = {}) => ({ status: 'Confirmed', surveyStatus: 'none', ...o });

  it.each([
    ['canceled', ev({ status: 'Canceled', registrationOpen: false }), reg(), true],
    ['canceled', ev({ status: 'Canceled', registrationOpen: false, hasEnded: true }), reg({ surveyStatus: 'pending' }), true],
    ['surveyPending', ev({ hasEnded: true, registrationOpen: false }), reg({ surveyStatus: 'pending' }), true],
    // Between two days of a multi-day repaso: the survey goes inside 'registered'.
    ['registered', ev({ registrationOpen: false }), reg({ surveyStatus: 'pending', surveySession: 0 }), true],
    ['ended', ev({ hasEnded: true, registrationOpen: false }), null, false],
    ['ended', ev({ hasEnded: true, registrationOpen: false }), reg({ surveyStatus: 'submitted' }), true],
    ['registered', ev(), reg(), true],
    ['registered', ev({ registrationOpen: false }), reg(), true],
    ['closed', ev({ registrationOpen: false }), null, false],
    ['closed', ev({ registrationOpen: false }), reg({ status: 'Canceled' }), true],
    ['register', ev(), null, false],
    ['register', ev(), null, true],
    ['paymentPending', ev(), reg({ status: 'PendingPayment' }), true],
    ['paymentPending', ev({ registrationOpen: false }), reg({ status: 'PendingPayment' }), true],
    ['ended', ev({ hasEnded: true, registrationOpen: false }), reg({ status: 'PendingPayment' }), true],
    ['register', ev(), reg({ status: 'PendingPayment' }), false],
    ['register', ev(), reg({ status: 'Canceled' }), true],
    ['pendingApproval', ev(), reg({ status: 'PendingApproval' }), true],
    ['pendingApproval', ev({ registrationOpen: false }), reg({ status: 'PendingApproval' }), true],
    ['rejected', ev(), reg({ status: 'Rejected' }), true],
    ['ended', ev({ hasEnded: true, registrationOpen: false }), reg({ status: 'PendingApproval' }), true],
    ['register', ev(), reg({ status: 'Rejected' }), false],
  ])('returns %s', (expected, event, myRegistration, isLoggedIn) => {
    expect(ctaState(event, myRegistration, isLoggedIn)).toBe(expected);
  });
});

describe('EventDetailView', () => {
  it('renders the public content with the description line breaks preserved', async () => {
    mockEvent();
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByRole('heading', { name: 'Repaso de Cálculo' })).toBeInTheDocument();
    expect(screen.getByText(/Línea 1/).textContent).toBe('Línea 1\nLínea 2');
    expect(screen.getByText('Cálculo Diferencial')).toBeInTheDocument();
    const tutorLink = screen.getByRole('link', { name: /Ana Pérez/ });
    expect(tutorLink).toHaveAttribute('href', '/home/buscar-tutores/tutor/t1');
    expect(tutorLink).toHaveTextContent('★ 4.8 (12)');
    expect(EventService.getBySlug).toHaveBeenCalledWith(SLUG);
  });

  it('shows the not-found state for an unknown slug', async () => {
    EventService.getBySlug.mockResolvedValue({ success: false, error: 'EVENT_NOT_FOUND', status: 404 });
    render(<EventDetailView slug="does-not-exist" />);
    expect(await screen.findByText("We couldn't find this event")).toBeInTheDocument();
  });

  it('anonymous "Sign me up" saves the pending URL and sends the person to login', async () => {
    loggedIn(false);
    mockEvent();
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));

    const target = `/eventos/${SLUG}?inscribir=1`;
    expect(savePendingBooking).toHaveBeenCalledWith(target);
    expect(mockPush).toHaveBeenCalledWith(`/auth/login?returnTo=${encodeURIComponent(target)}`);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps a valid ?ref= source through the login hand-off and drops an invalid one', async () => {
    loggedIn(false);
    mockEvent();
    mockSearch = new URLSearchParams('ref=Instagram');
    const { unmount } = render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    expect(savePendingBooking).toHaveBeenLastCalledWith(`/eventos/${SLUG}?inscribir=1&ref=instagram`);
    unmount();

    mockSearch = new URLSearchParams('ref=<script>');
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    expect(savePendingBooking).toHaveBeenLastCalledWith(`/eventos/${SLUG}?inscribir=1`);
  });

  it('renders the meeting link only in the registered state', async () => {
    mockEvent(baseEvent, confirmedRegistration);
    const { unmount } = render(<EventDetailView slug={SLUG} />);
    const join = await screen.findByRole('link', { name: /Join the session/ });
    expect(join).toHaveAttribute('href', confirmedRegistration.meetingUrl);
    expect(join).toHaveAttribute('target', '_blank');
    expect(join).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText("You're registered")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel registration' })).toBeInTheDocument();
    unmount();

    // Same data once the event is over: state "ended" → no meeting link.
    mockEvent(
      { ...baseEvent, hasEnded: true, registrationOpen: false },
      { ...confirmedRegistration, canCancel: false, surveyStatus: 'submitted' },
    );
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText('This event has ended')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Join the session/ })).toBeNull();
    expect(document.querySelector(`a[href="${confirmedRegistration.meetingUrl}"]`)).toBeNull();
  });

  it('a Confirmed registrant sees the amount they paid, not the list price or the early-bird offer', async () => {
    // Paid the early-bird price; the last slot is now theirs, so the offer reads "0 left".
    mockEvent(
      { ...baseEvent, price: 20000, earlyBird: { slots: 1, percent: 10, remaining: 0, discountedPrice: 18000 } },
      { ...confirmedRegistration, earlyBird: true, finalAmount: 18000 },
    );
    const { unmount } = render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText("You're registered")).toBeInTheDocument();
    expect(screen.getByText(/18\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/20\.000/)).toBeNull();
    unmount();

    // Paid the list price while discounted spots are still on offer: no "spots left" line.
    mockEvent(
      { ...baseEvent, price: 20000, earlyBird: { slots: 10, percent: 20, remaining: 3, discountedPrice: 16000 } },
      { ...confirmedRegistration, finalAmount: 20000 },
    );
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText("You're registered")).toBeInTheDocument();
    expect(screen.getByText(/20\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/16\.000/)).toBeNull();
    expect(screen.queryByText(/spots left/)).toBeNull();
  });

  it('a canceled event shows the banner and no longer advertises early-bird spots', async () => {
    mockEvent({
      ...baseEvent,
      status: 'Canceled',
      registrationOpen: false,
      price: 20000,
      earlyBird: { slots: 10, percent: 20, remaining: 3, discountedPrice: 16000 },
    });
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText('This event was canceled')).toBeInTheDocument();
    expect(screen.queryByText(/spots left/)).toBeNull();
    expect(screen.queryByRole('button', { name: /sign up/i })).toBeNull();
  });

  it('PendingPayment: shows the in-progress notice and a secondary "Retry payment" that opens the confirmation', async () => {
    mockEvent({ ...baseEvent, price: 20000 }, { status: 'PendingPayment', surveyStatus: 'none', meetingUrl: null });
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText('You have a payment in progress')).toBeInTheDocument();
    expect(screen.getByText(/If you didn't finish the payment, you can try again\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pay and sign up/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry payment' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Confirm your registration' })).toBeInTheDocument();
  });

  it('PendingPayment once registration has closed: notice without the retry', async () => {
    mockEvent(
      { ...baseEvent, price: 20000, registrationOpen: false },
      { status: 'PendingPayment', surveyStatus: 'none', meetingUrl: null },
    );
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText('You have a payment in progress')).toBeInTheDocument();
    expect(screen.getByText("If you already paid, wait a few minutes: we'll let you know by email."))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry payment' })).toBeNull();
    expect(screen.queryByText('Registration closed')).toBeNull();
  });

  it('shows the location instead of a link for an in-person registration', async () => {
    mockEvent(
      { ...baseEvent, modality: 'InPerson', location: 'Edificio ML, salón 515' },
      { ...confirmedRegistration, meetingUrl: null },
    );
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText("You're registered")).toBeInTheDocument();
    expect(screen.getAllByText('Edificio ML, salón 515').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /Join the session/ })).toBeNull();
  });

  it('auto-opens the confirmation once on ?inscribir=1 and clears the pending booking', async () => {
    mockEvent();
    mockSearch = new URLSearchParams('inscribir=1');
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Confirm your registration' })).toBeInTheDocument();
    expect(clearPendingBooking).toHaveBeenCalledTimes(1);
    // The marketing opt-in is unchecked by default.
    expect(
      screen.getByRole('checkbox', { name: 'I want to hear from Calico about upcoming reviews and events.' }),
    ).not.toBeChecked();
  });

  it('?encuesta=1 while anonymous sends the person to login and back to the survey', async () => {
    loggedIn(false);
    mockEvent({ ...baseEvent, hasEnded: true, registrationOpen: false });
    mockSearch = new URLSearchParams('encuesta=1');
    render(<EventDetailView slug={SLUG} />);
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        `/auth/login?returnTo=${encodeURIComponent(`/eventos/${SLUG}?encuesta=1`)}`,
      ),
    );
  });

  it('?encuesta=1 with a pending survey opens the survey modal', async () => {
    mockEvent(
      { ...baseEvent, hasEnded: true, registrationOpen: false },
      { ...confirmedRegistration, canCancel: false, surveyStatus: 'pending' },
    );
    mockSearch = new URLSearchParams('encuesta=1');
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByText('Did you attend Repaso de Cálculo?')).toBeInTheDocument();
  });

  describe('attendance link (?asistencia=CODE)', () => {
    const ended = { ...baseEvent, hasEnded: true, registrationOpen: false };
    const target = `/eventos/${SLUG}?asistencia=abc123`;

    beforeEach(() => {
      mockSearch = new URLSearchParams('asistencia=abc123');
    });

    it.each([
      ['Create my account', '/auth/register'],
      ['I already have an account', '/auth/login'],
    ])('anonymous: "%s" keeps the link through %s', async (name, path) => {
      loggedIn(false);
      mockEvent(ended);
      render(<EventDetailView slug={SLUG} />);

      fireEvent.click(await screen.findByRole('button', { name }));

      expect(savePendingBooking).toHaveBeenCalledWith(target);
      expect(mockPush).toHaveBeenCalledWith(`${path}?returnTo=${encodeURIComponent(target)}`);
      expect(EventService.claimAttendance).not.toHaveBeenCalled();
    });

    it('logged in: joins the event and goes straight to the survey', async () => {
      mockEvent(ended);
      EventService.claimAttendance.mockImplementation(async () => {
        mockEvent(ended, { ...confirmedRegistration, canCancel: false, surveyStatus: 'pending' });
        return { success: true };
      });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Did you attend Repaso de Cálculo?')).toBeInTheDocument();
      expect(EventService.claimAttendance).toHaveBeenCalledTimes(1);
      expect(EventService.claimAttendance).toHaveBeenCalledWith(SLUG, 'abc123');
      expect(clearPendingBooking).toHaveBeenCalled();
    });

    it('logged in with the survey already answered: no survey modal, the material is still there', async () => {
      const answered = {
        ...confirmedRegistration, canCancel: false, surveyStatus: 'submitted', materials: { count: 1, unlocked: true },
      };
      mockEvent(ended, answered);
      EventService.claimAttendance.mockResolvedValue({ success: true });
      EventService.listMaterials.mockResolvedValue({
        success: true,
        materials: [{ id: 'm1', fileName: 'repaso.pdf', mimeType: 'application/pdf', fileSize: 1024 }],
      });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('repaso.pdf')).toBeInTheDocument();
      expect(screen.queryByText('Did you attend Repaso de Cálculo?')).not.toBeInTheDocument();
    });

    it('a closed link says so', async () => {
      mockEvent(ended);
      EventService.claimAttendance.mockResolvedValue({ success: false, error: 'ATTENDANCE_CODE_INVALID', status: 403 });
      render(<EventDetailView slug={SLUG} />);
      expect(await screen.findByText('This link no longer works')).toBeInTheDocument();
    });

    it("the event's tutor is told there is no survey for them", async () => {
      mockEvent(ended);
      EventService.claimAttendance.mockResolvedValue({ success: false, error: 'EVENT_TUTOR', status: 409 });
      render(<EventDetailView slug={SLUG} />);
      expect(await screen.findByText(/You were a tutor in this review session/)).toBeInTheDocument();
    });

    it('a failed request can be retried', async () => {
      mockEvent(ended);
      EventService.claimAttendance.mockResolvedValueOnce({ success: false, error: null, status: 500 });
      render(<EventDetailView slug={SLUG} />);

      const retry = await screen.findByRole('button', { name: 'Try again' });
      EventService.claimAttendance.mockImplementation(async () => {
        mockEvent(ended, { ...confirmedRegistration, canCancel: false, surveyStatus: 'pending' });
        return { success: true };
      });
      fireEvent.click(retry);

      expect(await screen.findByText('Did you attend Repaso de Cálculo?')).toBeInTheDocument();
      expect(EventService.claimAttendance).toHaveBeenCalledTimes(2);
    });

    it('does nothing on a canceled event or one that has not ended', async () => {
      mockEvent({ ...baseEvent, status: 'Canceled', registrationOpen: false, hasEnded: true });
      const { unmount } = render(<EventDetailView slug={SLUG} />);
      await screen.findByRole('heading', { name: 'Repaso de Cálculo' });
      unmount();

      mockEvent(baseEvent);
      render(<EventDetailView slug={SLUG} />);
      await screen.findByRole('heading', { name: 'Repaso de Cálculo' });

      expect(EventService.claimAttendance).not.toHaveBeenCalled();
    });
  });

  it('free registration: confirm → register → success state → refresh', async () => {
    mockEvent();
    EventService.register.mockResolvedValue({ success: true, registration: { id: 'r1', status: 'Confirmed' } });
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm registration' }));

    expect(await screen.findByText("All set! You're registered")).toBeInTheDocument();
    expect(EventService.register).toHaveBeenCalledWith(SLUG, { source: undefined, marketingOptIn: true });
    await waitFor(() => expect(EventService.getBySlug).toHaveBeenCalledTimes(2));
  });

  it('ALREADY_REGISTERED refreshes instead of showing an error', async () => {
    mockEvent();
    EventService.register.mockResolvedValue({ success: false, error: 'ALREADY_REGISTERED', status: 409 });
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm registration' }));
    await waitFor(() => expect(EventService.getBySlug).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('maps EVENT_NOT_OPEN to its message', async () => {
    mockEvent();
    EventService.register.mockResolvedValue({ success: false, error: 'EVENT_NOT_OPEN', status: 409 });
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm registration' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Registration for this event is no longer open.');
  });

  it('maps EVENT_TUTOR to its message', async () => {
    mockEvent();
    EventService.register.mockResolvedValue({ success: false, error: 'EVENT_TUTOR', status: 409 });
    render(<EventDetailView slug={SLUG} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign me up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm registration' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("You're a tutor of this event, so you can't register.");
  });

  describe('paid registration', () => {
    const paidEvent = {
      ...baseEvent,
      price: 20000,
      earlyBird: { slots: 10, percent: 20, remaining: 3, discountedPrice: 16000 },
    };
    const checkout = {
      reference: 'EVT-1',
      amountInCents: 1600000,
      currency: 'COP',
      publicKey: 'pub_test_x',
      signature: 'sig',
      quote: { listPrice: 20000, discountAmount: 4000, finalAmount: 16000, earlyBird: true },
      customer: { email: 't@example.com', fullName: 'Test', phoneNumber: '3000000000' },
    };

    async function openAndPay(result) {
      mockEvent(paidEvent);
      EventService.startCheckout.mockResolvedValue({ success: true, checkout });
      createWompiWidget.mockReturnValue({ widget: true });
      openWompiCheckout.mockImplementation((_widget, onResult) => onResult(result));
      const view = render(<EventDetailView slug={SLUG} />);
      fireEvent.click(await screen.findByRole('button', { name: /Pay and sign up/ }));
      // The modal's confirm ("Pay $ 16.000") — the page CTA reads "Pay and sign up …".
      fireEvent.click(screen.getByRole('button', { name: /^Pay \$/ }));
      return view;
    }

    it('APPROVED → confirm-payment → success', async () => {
      EventService.confirmPayment.mockResolvedValue({ success: true, result: {} });
      await openAndPay({ transaction: { id: 'tx-1', status: 'APPROVED' } });

      expect(await screen.findByText("All set! You're registered")).toBeInTheDocument();
      expect(EventService.startCheckout).toHaveBeenCalledWith(SLUG, { source: undefined, marketingOptIn: false });
      expect(loadWompiScript).toHaveBeenCalled();
      expect(createWompiWidget).toHaveBeenCalledWith(expect.objectContaining({
        amountInCents: 1600000, reference: 'EVT-1', publicKey: 'pub_test_x', signature: 'sig',
        customer: checkout.customer,
      }));
      expect(EventService.confirmPayment).toHaveBeenCalledWith({ reference: 'EVT-1', transactionId: 'tx-1' });
    });

    it('widget closed without a result → paymentClosed', async () => {
      await openAndPay(null);
      expect(await screen.findByText('You closed the payment without finishing it. You can try again.'))
        .toBeInTheDocument();
    });

    it('DECLINED → paymentDeclined', async () => {
      await openAndPay({ transaction: { id: 'tx-2', status: 'DECLINED' } });
      expect(await screen.findByText('Your payment was declined. Try another payment method.'))
        .toBeInTheDocument();
    });

    it('any other status → paymentError', async () => {
      await openAndPay({ transaction: { id: 'tx-3', status: 'ERROR' } });
      expect(await screen.findByText('Something went wrong with the payment. Please try again.'))
        .toBeInTheDocument();
    });

    it('PENDING (PSE / Nequi) → no confirm-payment, "don\'t pay again" message, then polls until Confirmed', async () => {
      await openAndPay({ transaction: { id: 'tx-5', status: 'PENDING' } });
      expect(
        await screen.findByText("Your payment is being processed. We'll confirm by email once it's approved; don't pay again."),
      ).toBeInTheDocument();
      expect(EventService.confirmPayment).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText('Something went wrong with the payment. Please try again.')).toBeNull();

      EventService.getBySlug.mockResolvedValue({
        success: true, event: paidEvent, myRegistration: { ...confirmedRegistration, finalAmount: 16000 },
      });
      expect(await screen.findByText("All set! You're registered", {}, { timeout: 5000 })).toBeInTheDocument();
    });

    it('is not dismissible while confirming (Escape, overlay click, "Not now")', async () => {
      EventService.confirmPayment.mockResolvedValue({ success: false, error: 'INTERNAL_ERROR', status: 500 });
      const { unmount } = await openAndPay({ transaction: { id: 'tx-6', status: 'APPROVED' } });
      await screen.findByText("Your payment was approved; we're confirming your registration…");

      fireEvent.keyDown(document, { key: 'Escape' });
      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog.parentElement);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Not now' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      unmount();
    });

    it('APPROVED but confirm-payment fails → processing message, then polls until Confirmed', async () => {
      EventService.confirmPayment.mockResolvedValue({ success: false, error: 'INTERNAL_ERROR', status: 500 });
      await openAndPay({ transaction: { id: 'tx-4', status: 'APPROVED' } });
      expect(await screen.findByText("Your payment was approved; we're confirming your registration…"))
        .toBeInTheDocument();

      EventService.getBySlug.mockResolvedValue({
        success: true, event: paidEvent, myRegistration: { ...confirmedRegistration, finalAmount: 16000 },
      });
      expect(await screen.findByText("All set! You're registered", {}, { timeout: 5000 })).toBeInTheDocument();
    });
  });

  describe('approval events (requiresApproval)', () => {
    const approvalEvent = { ...baseEvent, price: 25000, requiresApproval: true };
    const pendingRegistration = {
      ...confirmedRegistration,
      status: 'PendingApproval',
      finalAmount: 25000,
      confirmedAt: null,
      refundable: false,
      meetingUrl: null,
      materials: null,
    };

    const withPhone = (phone) => {
      const setUserField = jest.fn();
      useAuth.mockReturnValue({
        user: { isLoggedIn: true, uid: 'u1', name: 'Test', email: 't@example.com', phone }, loading: false, setUserField,
      });
      return setUserField;
    };

    it('asks for a spot (never Wompi) and ends on "Request sent"', async () => {
      withPhone('+57 3001234567');
      mockEvent(approvalEvent);
      EventService.register.mockResolvedValue({ success: true, registration: { id: 'r1', status: 'PendingApproval' } });
      render(<EventDetailView slug={SLUG} />);

      fireEvent.click(await screen.findByRole('button', { name: /^Request a spot/ }));
      expect(screen.getByText(/Payment is by bank transfer/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

      expect(await screen.findByText('Request sent!')).toBeInTheDocument();
      expect(EventService.register).toHaveBeenCalledWith(SLUG, { source: undefined, marketingOptIn: false });
      expect(EventService.startCheckout).not.toHaveBeenCalled();
      expect(loadWompiScript).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Your phone number')).toBeNull();
      expect(UserService.updateUser).not.toHaveBeenCalled();
    });

    it('a profile without a phone is asked for it once; it is saved before the request', async () => {
      const setUserField = withPhone('');
      mockEvent(approvalEvent);
      UserService.updateUser.mockResolvedValue({ success: true, user: {} });
      EventService.register.mockResolvedValue({ success: true, registration: { id: 'r1', status: 'PendingApproval' } });
      render(<EventDetailView slug={SLUG} />);

      fireEvent.click(await screen.findByRole('button', { name: /^Request a spot/ }));
      const send = screen.getByRole('button', { name: 'Send request' });
      expect(send).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Your phone number'), { target: { value: '300 123-4567' } });
      fireEvent.click(send);

      expect(await screen.findByText('Request sent!')).toBeInTheDocument();
      expect(UserService.updateUser).toHaveBeenCalledWith('u1', { phoneNumber: '+57 3001234567' });
      expect(setUserField).toHaveBeenCalledWith('phone', '+57 3001234567');
      expect(UserService.updateUser.mock.invocationCallOrder[0]).toBeLessThan(EventService.register.mock.invocationCallOrder[0]);
    });

    it('an invalid or unsaved phone stops before the request', async () => {
      withPhone('');
      mockEvent(approvalEvent);
      UserService.updateUser.mockResolvedValue({ success: false, user: null });
      render(<EventDetailView slug={SLUG} />);
      fireEvent.click(await screen.findByRole('button', { name: /^Request a spot/ }));

      fireEvent.change(screen.getByLabelText('Your phone number'), { target: { value: '12' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid phone number.');
      expect(UserService.updateUser).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText('Your phone number'), { target: { value: '3001234567' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't save your phone number/);
      expect(EventService.register).not.toHaveBeenCalled();
    });

    it('PHONE_REQUIRED from the API (stale profile) reveals the phone field', async () => {
      withPhone('+57 3001234567');
      mockEvent(approvalEvent);
      EventService.register.mockResolvedValue({ success: false, error: 'PHONE_REQUIRED', status: 409 });
      render(<EventDetailView slug={SLUG} />);
      fireEvent.click(await screen.findByRole('button', { name: /^Request a spot/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

      expect(await screen.findByLabelText('Your phone number')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('We need your phone number to arrange the payment.');
    });

    it('a pending request shows the notice, no link, and can be withdrawn', async () => {
      mockEvent(approvalEvent, pendingRegistration);
      EventService.cancelRegistration.mockResolvedValue({ success: true, refundable: false });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Request sent')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Join/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Withdraw request' }));
      expect(screen.getByText(/withdraw your registration request for Repaso de Cálculo/)).toBeInTheDocument();
      expect(screen.queryByLabelText(/refund/i)).toBeNull();
      fireEvent.click(screen.getAllByRole('button', { name: 'Withdraw request' }).at(-1));

      expect(await screen.findByText('You withdrew your registration request.')).toBeInTheDocument();
      expect(EventService.cancelRegistration).toHaveBeenCalledWith(SLUG, {});
    });

    it('a rejected registration says so and offers no sign-up', async () => {
      mockEvent(approvalEvent, { ...pendingRegistration, status: 'Rejected', canCancel: false });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Your registration was not approved')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Request a spot/ })).toBeNull();
    });
  });

  describe('study material', () => {
    const endedEvent = { ...baseEvent, hasEnded: true, registrationOpen: false };
    const FILES = [{ id: 'm1', fileName: 'Guía de ejercicios.pdf', fileSize: 2 * 1024 * 1024, mimeType: 'application/pdf' }];

    it('locked until the survey is answered: shows the count and the survey button, loads nothing', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'pending', materials: { count: 2, unlocked: false } });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('There are 2 study materials. Answer the survey to see them.')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Answer the survey' }).length).toBeGreaterThan(0);
      expect(EventService.listMaterials).not.toHaveBeenCalled();
    });

    it('unlocked: lists the files and asks for a fresh download URL on click', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'submitted', materials: { count: 1, unlocked: true } });
      EventService.listMaterials.mockResolvedValue({ success: true, materials: FILES });
      EventService.getMaterialDownloadUrl.mockResolvedValue({ success: false, status: 500 });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Guía de ejercicios.pdf')).toBeInTheDocument();
      expect(EventService.listMaterials).toHaveBeenCalledWith(SLUG);
      fireEvent.click(screen.getByRole('button', { name: 'Download Guía de ejercicios.pdf' }));

      expect(await screen.findByText('The file could not be downloaded. Please try again.')).toBeInTheDocument();
      expect(EventService.getMaterialDownloadUrl).toHaveBeenCalledWith(SLUG, 'm1');
    });

    it('unlocked: a link opens in a new tab, shows where it goes and asks the API for nothing', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'submitted', materials: { count: 1, unlocked: true } });
      EventService.listMaterials.mockResolvedValue({
        success: true,
        materials: [{ id: 'm2', fileName: 'Session recording', url: 'https://www.youtube.com/watch?v=abc', fileSize: null, mimeType: null }],
      });
      render(<EventDetailView slug={SLUG} />);

      const open = await screen.findByRole('link', { name: 'Open Session recording in a new tab' });
      expect(open).toHaveAttribute('href', 'https://www.youtube.com/watch?v=abc');
      expect(open).toHaveAttribute('target', '_blank');
      expect(open).toHaveAttribute('rel', 'noopener noreferrer');
      expect(screen.getByText('youtube.com')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Download Session recording' })).toBeNull();
      expect(EventService.getMaterialDownloadUrl).not.toHaveBeenCalled();
    });

    it('locked: no stars to rate the material', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'pending', materials: { count: 2, unlocked: false } });
      render(<EventDetailView slug={SLUG} />);

      await screen.findByText('There are 2 study materials. Answer the survey to see them.');
      expect(screen.queryByText('Was this material helpful?')).toBeNull();
    });

    it('unlocked: rates all the material from the saved stars (F8.8)', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'submitted', materials: { count: 1, unlocked: true } });
      EventService.listMaterials.mockResolvedValue({ success: true, materials: FILES, myRating: 2 });
      EventService.rateMaterials.mockResolvedValue({ success: true, rating: 4 });
      render(<EventDetailView slug={SLUG} />);

      const group = await screen.findByRole('group', { name: 'Was this material helpful?' });
      expect(within(group).getByRole('button', { name: '2 stars' })).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(within(group).getByRole('button', { name: '4 stars' }));

      expect(await screen.findByText('Thanks! You can change your rating anytime.')).toBeInTheDocument();
      expect(EventService.rateMaterials).toHaveBeenCalledWith(SLUG, 4);
      expect(within(group).getByRole('button', { name: '4 stars' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('no section without material or for someone not Confirmed', async () => {
      mockEvent(endedEvent, { ...confirmedRegistration, surveyStatus: 'submitted', materials: { count: 0, unlocked: true } });
      render(<EventDetailView slug={SLUG} />);
      await screen.findByText('Repaso de Cálculo');
      expect(screen.queryByText('Study material')).toBeNull();
    });
  });
});

describe('EventDetailView — multi-day repaso and both links', () => {
  // Bogotá = UTC−5. Day 1: 18 Oct 18:00–20:00; day 2: 20 Oct 15:00–17:00.
  const sessions = [
    { startsAt: '2026-10-18T23:00:00.000Z', endsAt: '2026-10-19T01:00:00.000Z', durationHours: null },
    { startsAt: '2026-10-20T20:00:00.000Z', endsAt: '2026-10-20T22:00:00.000Z', durationHours: null },
  ];
  const multiDay = {
    ...baseEvent, sessions, startsAt: sessions[0].startsAt, endsAt: sessions[1].endsAt, timeTbc: false,
  };

  const sessionItems = () => within(screen.getByRole('list', { name: 'Review sessions' })).getAllByRole('listitem');

  it('lists every session with its day and hours', async () => {
    mockEvent(multiDay);
    render(<EventDetailView slug={SLUG} />);
    await screen.findByRole('heading', { name: 'Repaso de Cálculo' });

    const items = sessionItems();
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/Day 1 · Sunday, October 18/);
    expect(items[0]).toHaveTextContent(/6:00\sPM – 8:00\sPM/);
    expect(items[1]).toHaveTextContent(/Day 2 · Tuesday, October 20/);
    expect(items[1]).toHaveTextContent(/3:00\sPM – 5:00\sPM/);
  });

  it('with the time to be confirmed shows each day with "to be confirmed" and its hours', async () => {
    const tbc = [
      { startsAt: '2026-10-19T05:00:00.000Z', endsAt: '2026-10-20T04:59:00.000Z', durationHours: 2 },
      { startsAt: '2026-10-21T05:00:00.000Z', endsAt: '2026-10-22T04:59:00.000Z', durationHours: 3 },
    ];
    mockEvent({ ...multiDay, timeTbc: true, sessions: tbc, startsAt: tbc[0].startsAt, endsAt: tbc[1].endsAt });
    render(<EventDetailView slug={SLUG} />);
    await screen.findByRole('heading', { name: 'Repaso de Cálculo' });

    const items = sessionItems();
    expect(items[0]).toHaveTextContent(/Day 1 · Monday, October 19 — Time to be confirmed · 2 h/);
    expect(items[1]).toHaveTextContent(/Day 2 · Wednesday, October 21 — Time to be confirmed · 3 h/);
  });

  it('a single-session repaso keeps its usual date line and no session list', async () => {
    mockEvent();
    render(<EventDetailView slug={SLUG} />);
    await screen.findByRole('heading', { name: 'Repaso de Cálculo' });
    expect(screen.queryByRole('list', { name: 'Review sessions' })).toBeNull();
  });

  describe('one survey per day', () => {
    const states = (...list) => list.map((status, index) => ({ index, status }));

    it('between the days: the day 1 survey button, above the link for day 2; the material asks for every day', async () => {
      mockEvent({ ...multiDay, registrationOpen: false }, {
        ...confirmedRegistration,
        canCancel: false,
        surveyStatus: 'pending',
        surveySession: 0,
        surveySessions: states('pending', 'locked'),
        materials: { count: 2, unlocked: false },
      });
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Day 1 is over')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Answer the day 1 survey' }).length).toBe(2); // CTA + material
      expect(screen.getByRole('link', { name: /Join the session/ })).toBeInTheDocument();
      expect(screen.getByText('There are 2 study materials. Answer the survey of each day that has ended to see them.'))
        .toBeInTheDocument();

      fireEvent.click(screen.getAllByRole('button', { name: 'Answer the day 1 survey' })[0]);
      expect(await screen.findByText('Did you attend day 1 of Repaso de Cálculo?')).toBeInTheDocument();
    });

    it('between the days with the day 1 survey answered: no survey button, the material is open', async () => {
      mockEvent({ ...multiDay, registrationOpen: false }, {
        ...confirmedRegistration,
        canCancel: false,
        surveyStatus: 'submitted',
        surveySession: null,
        surveySessions: states('submitted', 'locked'),
        materials: { count: 1, unlocked: true },
      });
      EventService.listMaterials.mockResolvedValue({ success: true, materials: [] });
      render(<EventDetailView slug={SLUG} />);

      await screen.findByRole('link', { name: /Join the session/ });
      expect(screen.queryByText('Day 1 is over')).toBeNull();
      expect(screen.queryByRole('button', { name: /survey/ })).toBeNull();
      expect(EventService.listMaterials).toHaveBeenCalledWith(SLUG);
    });

    it('after the last day: ?encuesta=1 opens the survey of the day still missing', async () => {
      mockEvent({ ...multiDay, hasEnded: true, registrationOpen: false }, {
        ...confirmedRegistration,
        canCancel: false,
        surveyStatus: 'pending',
        surveySession: 1,
        surveySessions: states('submitted', 'pending'),
      });
      mockSearch = new URLSearchParams('encuesta=1');
      render(<EventDetailView slug={SLUG} />);

      expect(await screen.findByText('Did you attend day 2 of Repaso de Cálculo?')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Answer the day 2 survey' }).length).toBeGreaterThan(0);
    });
  });

  it('a confirmed student sees both the meeting and the WhatsApp group buttons', async () => {
    mockEvent(multiDay, { ...confirmedRegistration, whatsappUrl: 'https://chat.whatsapp.com/xyz' });
    render(<EventDetailView slug={SLUG} />);
    expect(await screen.findByRole('link', { name: /Join the session/ })).toHaveAttribute('href', confirmedRegistration.meetingUrl);
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', 'https://chat.whatsapp.com/xyz');
  });
});
