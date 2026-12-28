/**
 * SessionDetailView y NotifyMeButton en los dos idiomas: ningún texto fijo,
 * y la fecha en hora de Bogotá con mayúscula solo al principio.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import SessionDetailView from '@/app/components/SessionDetailView/SessionDetailView';
import NotifyMeButton from '@/app/components/NotifyMeButton/NotifyMeButton';
import CourseNotifyService from '@/app/services/integrations/CourseNotifyService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import { authFetch } from '@/app/services/authFetch';

const LOCALES = {
  es: require('@/lib/i18n/locales/es.json'),
  en: require('@/lib/i18n/locales/en.json'),
};

// setupTests lo reemplaza por un doble en inglés; aquí se prueba el real.
jest.unmock('@/lib/i18n');

const mockUser = { uid: 'stu-1' };
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getSessionById: jest.fn() },
}));
jest.mock('@/app/services/core/SessionInvitationService', () => ({ SessionInvitationService: { leave: jest.fn() } }));
jest.mock('@/app/services/authFetch', () => ({
  authFetch: jest.fn().mockResolvedValue({ ok: true, data: { success: true, attachments: [] } }),
}));
jest.mock('@/app/services/integrations/CourseNotifyService', () => ({
  __esModule: true,
  default: { subscribe: jest.fn() },
}));
jest.mock('@/app/components/GroupSessionPanel/GroupSessionPanel', () => () => null);
jest.mock('@/app/components/RescheduleRequest/RescheduleRequestPanel', () => () => null);
const mockMaterialsMounted = jest.fn();
jest.mock('@/app/components/SessionMaterials/SessionMaterials', () => function Materials() {
  const { useEffect } = require('react');
  useEffect(() => { mockMaterialsMounted(); }, []);
  return null;
});
jest.mock('@/app/components/ReviewModal/ReviewModal', () => function Review({ onClose }) {
  return <button type="button" onClick={onClose}>send-review</button>;
});
jest.mock('@/app/components/CancellationModal/CancellationModal', () => () => null);
jest.mock('@/app/components/StudentReviewModal/StudentReviewModal', () => () => null);

const session = {
  id: 'abcdef12-0000',
  tutorId: 'tut-1',
  status: 'Accepted',
  sessionType: 'Individual',
  // 8:00 p. m. del martes 22 en Bogotá; en UTC ya es miércoles 23.
  startTimestamp: '2099-12-23T01:00:00.000Z',
  endTimestamp: '2099-12-23T02:00:00.000Z',
  price: 45000,
  course: { name: 'Curso', code: 'ISIS1221' },
  tutor: { name: 'Ana', email: 'ana@x.co' },
  participants: [{ studentId: 'stu-1', student: { name: 'Beto', email: 'beto@x.co' } }],
};

const renderIn = (locale, ui) => {
  window.localStorage.setItem('locale', locale);
  return render(<I18nProvider initialLocale={locale}>{ui}</I18nProvider>);
};

beforeEach(() => jest.clearAllMocks());
afterAll(() => window.localStorage.removeItem('locale'));

describe('SessionDetailView', () => {
  it.each([
    ['es', 'Martes, 22 de diciembre de 2099'],
    ['en', 'Tuesday, December 22, 2099'],
  ])('shows its texts and the Bogotá date in %s', async (locale, date) => {
    const m = LOCALES[locale].sessionDetailView;
    renderIn(locale, <SessionDetailView session={session} />);

    expect(await screen.findByText(LOCALES[locale].attachmentList.empty)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: m.title.student })).toBeInTheDocument();
    expect(screen.getByText(LOCALES[locale].sessionsPanel.phase.scheduled)).toBeInTheDocument();
    expect(screen.getByText(m.banners.acceptedStudent)).toBeInTheDocument();
    expect(screen.getByText(m.policy.title)).toBeInTheDocument();
    expect(screen.getByText(m.actions.cancel)).toBeInTheDocument();
    expect(screen.getByText(date)).toBeInTheDocument();
    // They talk through the chat: the tutor's email is not on the page.
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.queryByText('ana@x.co')).not.toBeInTheDocument();
  });

  it.each(['es', 'en'])('says on a canceled session that the tutor did not come, in %s', async (locale) => {
    const m = LOCALES[locale];
    authFetch.mockResolvedValueOnce({
      ok: true,
      data: { success: true, role: 'organizer', canReport: false, opensAt: null, report: { status: 'Confirmed', resolution: 'Refund', absentParty: 'Tutor', mine: true } },
    });
    renderIn(locale, <SessionDetailView session={{ ...session, status: 'Canceled' }} />);
    expect(await screen.findByText(m.noShow.decided.Refund.student)).toBeInTheDocument();
    expect(screen.getByText(m.sessionDetailView.unavailable.canceled)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: m.noShow.contact.cta })).toBeInTheDocument();
  });

  it('lets the student review a session that is over, which reads the material again', async () => {
    const m = LOCALES.es.sessionDetailView;
    const over = { ...session, startTimestamp: '2026-01-10T15:00:00.000Z', endTimestamp: '2026-01-10T16:00:00.000Z', price: undefined, payments: [{ amount: 52000 }], reviews: [] };
    TutoringSessionService.getSessionById.mockResolvedValue({
      ...over, reviews: [{ studentId: 'stu-1', status: 'done', rating: 4, comment: 'Muy clara' }],
    });
    renderIn('es', <SessionDetailView session={over} isModal onClose={jest.fn()} />);

    expect(screen.getByText(LOCALES.es.sessionsPanel.phase.ended)).toBeInTheDocument();
    expect(screen.queryByText(m.banners.acceptedStudent)).not.toBeInTheDocument();
    expect(screen.getByText(/52\.000/)).toBeInTheDocument();
    expect(mockMaterialsMounted).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: m.myReview.rate }));
    fireEvent.click(screen.getByText('send-review'));

    expect(await screen.findByText('Muy clara')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '4 de 5 estrellas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.myReview.edit })).toBeInTheDocument();
    expect(mockMaterialsMounted).toHaveBeenCalledTimes(2);
  });

  it('opens a canceled session in its window, with what it was and what it cost', () => {
    const m = LOCALES.es.sessionDetailView;
    const onClose = jest.fn();
    renderIn('es', <SessionDetailView session={{ ...session, status: 'Canceled' }} isModal onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(m.unavailable.closed.Canceled);
    expect(dialog).toHaveTextContent('Curso');
    expect(dialog).toHaveTextContent('45.000');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['es', 'en'])('explains a session that does not exist in %s', async (locale) => {
    TutoringSessionService.getSessionById.mockResolvedValue(null);
    renderIn(locale, <SessionDetailView sessionId="nope" />);
    expect(await screen.findByText(LOCALES[locale].sessionDetailView.errors.notFound)).toBeInTheDocument();
  });
});

describe('NotifyMeButton', () => {
  it.each(['es', 'en'])('is labeled in %s before and after subscribing', async (locale) => {
    const m = LOCALES[locale].notifyMe;
    CourseNotifyService.subscribe.mockResolvedValue({ ok: true, status: 201, data: { state: 'created' } });
    renderIn(locale, <NotifyMeButton courseId="c1" />);
    fireEvent.click(screen.getByRole('button', { name: m.idle }));
    expect(await screen.findByRole('button', { name: m.success })).toBeDisabled();
  });
});
