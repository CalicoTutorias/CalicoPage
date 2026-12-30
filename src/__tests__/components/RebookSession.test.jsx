/**
 * Booking a declined session again (/sessions/[id]/reagendar): tutors at the
 * same time, other hours, a package, the refund and what the server refuses.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RebookSession from '@/app/components/RebookSession/RebookSession';
import { TutorConfirmationService } from '@/app/services/core/TutorConfirmationService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import { I18nProvider } from '@/lib/i18n';

// setupTests replaces it with a double in English; here the real texts are read.
jest.unmock('@/lib/i18n');
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/app/services/core/TutorConfirmationService', () => ({
  TutorConfirmationService: { rebookOptions: jest.fn(), rebook: jest.fn() },
}));
jest.mock('@/app/services/core/TutoringSessionService', () => ({ TutoringSessionService: { getSessionById: jest.fn() } }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: { uid: 'stu' } }) }));
jest.mock('@/app/components/CancellationModal/CancellationModal', () => function RefundWindow() { return <p>refund-window</p>; });

const START = '2027-02-10T15:00:00.000Z';
const options = (extra) => ({
  success: true, mode: 'move', minutes: 60,
  session: {
    id: 's1', course: { id: 'c1', name: 'Cálculo' }, tutor: { id: 't1', name: 'Carlos' }, startTimestamp: START,
    endTimestamp: '2027-02-10T16:00:00.000Z', sessionType: 'Individual', maxCapacity: 1, reason: 'Tengo un parcial',
  },
  refund: { available: true, amount: 40000 }, tutors: [], slots: [],
  sameTime: [
    { id: 't2', name: 'Diana', samePayment: true, amount: 40000, rating: 5, reviewCount: 2 },
    { id: 't3', name: 'Elena', samePayment: false, amount: 45000, rating: null, reviewCount: 0 },
  ],
  ...extra,
});
const open = async (given) => {
  localStorage.setItem('calico_locale', 'es');
  TutorConfirmationService.rebookOptions.mockResolvedValue(given);
  render(<I18nProvider initialLocale="es"><RebookSession sessionId="s1" /></I18nProvider>);
  await waitFor(() => expect(screen.queryByText('Buscando opciones para ti…')).not.toBeInTheDocument());
};

const PATHS = { same: /Otro tutor, en ese mismo horario/, own: /Mismo tutor, en otro horario/, other: /Otro tutor, en otro horario/ };
const choose = (path) => fireEvent.click(screen.getByRole('radio', { name: PATHS[path] }));

beforeEach(() => jest.clearAllMocks());

it('books the same time with another tutor, after confirming it, without paying again', async () => {
  TutorConfirmationService.rebook.mockResolvedValue({ success: true, session: { id: 'new' } });
  await open(options());

  expect(screen.getByText('Tengo un parcial')).toBeInTheDocument();
  // Nothing is chosen for the student.
  expect(screen.queryByText('Mismo precio: no pagas de nuevo')).not.toBeInTheDocument();
  choose('same');
  expect(screen.getByText('Mismo precio: no pagas de nuevo')).toBeInTheDocument();
  // Another price is another booking: it goes to the usual checkout.
  expect(screen.getByRole('link', { name: 'Reservar con Elena y pagar aparte' })).toHaveAttribute('href', expect.stringContaining('/home/agendar?tutorId=t3'));

  fireEvent.click(screen.getByRole('button', { name: 'Elegir a Diana' }));
  expect(TutorConfirmationService.rebook).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reagendar' }));

  expect(await screen.findByText('¡Listo, reagendaste tu tutoría!')).toBeInTheDocument();
  expect(TutorConfirmationService.rebook).toHaveBeenCalledWith('s1', { tutorId: 't2', startTimestamp: START });
  expect(screen.getByRole('link', { name: 'Ver la nueva tutoría' })).toHaveAttribute('href', '/sessions/new/detail');
});

it('nobody at the same time nor other hours: says it and offers to search and the refund', async () => {
  TutoringSessionService.getSessionById.mockResolvedValue({ id: 's1' });
  await open(options({ sameTime: [] }));

  for (const path of Object.values(PATHS)) expect(screen.getByRole('radio', { name: path })).toBeDisabled();
  expect(screen.queryByRole('link', { name: 'Escribirle a Calico' })).not.toBeInTheDocument(); // the tutor did answer
  expect(screen.getByRole('link', { name: 'Buscar tutores' })).toHaveAttribute('href', '/home/buscar-tutores');
  fireEvent.click(screen.getByRole('button', { name: 'Pedir devolución' }));
  expect(await screen.findByText('refund-window')).toBeInTheDocument();
});

it('the hour was taken meanwhile: says it in the window and keeps the page', async () => {
  TutorConfirmationService.rebook.mockResolvedValue({ success: false, code: 'SESSION_CONFLICT' });
  await open(options());
  choose('same');
  fireEvent.click(screen.getByRole('button', { name: 'Elegir a Diana' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reagendar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Alguien acaba de tomar esa hora');
});

it('booked from a package: the hours are back and it is booked from there', async () => {
  await open(options({ mode: 'package', sameTime: [], refund: { available: false, amount: 0 } }));
  expect(screen.getByText(/Las horas volvieron a tu paquete/)).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: PATHS.other })).not.toBeInTheDocument();
  choose('own');
  expect(screen.getByRole('link', { name: 'Ver horarios' })).toHaveAttribute('href', '/home/buscar-tutores/tutor/t1?courseId=c1');
  expect(screen.queryByRole('button', { name: 'Pedir devolución' })).not.toBeInTheDocument();
});

it('already booked again: leads to the new one', async () => {
  await open({ success: false, code: 'REBOOK_NOT_AVAILABLE', rebookedToId: 'new' });
  expect(screen.getByText('Esta tutoría no se puede reagendar')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver la nueva tutoría' })).toHaveAttribute('href', '/sessions/new/detail');
});

describe('the tutor did not answer in time', () => {
  const HOUR = '2027-02-11T15:00:00.000Z';
  const unanswered = (extra) => {
    const base = options(extra);
    return { ...base, session: { ...base.session, reason: null, noResponse: true } };
  };
  const hours = {
    tutors: [{ id: 't1', name: 'Carlos', rating: 5, reviewCount: 1 }, { id: 't2', name: 'Diana', rating: 5, reviewCount: 2 }],
    slots: [{ startTimestamp: HOUR, options: [{ tutorId: 't1', durations: [60] }, { tutorId: 't2', durations: [60] }] }],
  };

  beforeEach(() => jest.useFakeTimers({ now: new Date('2027-02-09T15:00:00.000Z'), doNotFake: ['setTimeout', 'setInterval', 'queueMicrotask', 'nextTick'] }));
  afterEach(() => jest.useRealTimers());

  it('tells until when the same time can be taken', async () => {
    await open(unanswered({ sameTimeUntil: '2027-02-09T21:00:00.000Z' }));
    expect(screen.getByText(/Tu tutoría de Cálculo era el .* no respondió a tiempo/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Hasta el martes, 9 de febrero.*4:00.* mantener tu hora/ })).toBeEnabled();
  });

  it.each([['own', 'Carlos', 't1'], ['other', 'Diana', 't2']])('%s: shows only the hours of that choice', async (path, name, tutorId) => {
    TutorConfirmationService.rebook.mockResolvedValue({ success: true, session: { id: 'new' } });
    await open(unanswered(hours));
    choose(path);
    const buttons = await screen.findAllByRole('button', { name: /Carlos|Diana/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName(expect.stringContaining(name));
    fireEvent.click(buttons[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reagendar' }));
    await waitFor(() => expect(TutorConfirmationService.rebook).toHaveBeenCalledWith('s1', { tutorId, startTimestamp: HOUR }));
  });

  it('nobody at that time: another time, or Calico on WhatsApp', async () => {
    await open(unanswered({ ...hours, sameTime: [] }));
    expect(screen.getByRole('radio', { name: PATHS.same })).toBeDisabled();
    expect(screen.getByRole('radio', { name: PATHS.own })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Escribirle a Calico' })).toHaveAttribute('href', expect.stringMatching(/^https:\/\/wa\.me\/57\d+\?text=/));
  });
});
