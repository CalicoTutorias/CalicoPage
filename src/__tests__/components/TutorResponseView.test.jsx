/**
 * The page the tutor's email opens (/responder-tutoria/[token]): opening it
 * answers nothing, each answer is a press, and every state explains itself.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TutorResponseView from '@/app/responder-tutoria/[token]/TutorResponseView';
import { TutorConfirmationService } from '@/app/services/core/TutorConfirmationService';
import { I18nProvider } from '@/lib/i18n';

// setupTests replaces it with a double in English; here the real texts are read.
jest.unmock('@/lib/i18n');
jest.mock('@/app/services/core/TutorConfirmationService', () => ({
  TutorConfirmationService: { preview: jest.fn(), answer: jest.fn() },
}));
jest.mock('@/app/invitacion/[key]/InvitationHeader', () => () => null);

const view = (state, extra) => ({
  state, sessionId: 's1', course: { name: 'Cálculo', code: 'MATE1203' }, studentName: 'Laura', isGroup: false, maxCapacity: 1,
  startTimestamp: '2027-02-10T15:00:00.000Z', endTimestamp: '2027-02-10T16:00:00.000Z', locationType: 'Virtual', topicsToReview: 'Integrales', ...extra,
});
const open = (props) => {
  localStorage.setItem('calico_locale', 'es');
  return render(<I18nProvider initialLocale="es"><TutorResponseView token="tok" startDeclining={false} {...props} /></I18nProvider>);
};

beforeEach(() => {
  jest.clearAllMocks();
  TutorConfirmationService.preview.mockResolvedValue({ success: true, view: view('pending') });
});

it('shows the session and answers only when a button is pressed', async () => {
  TutorConfirmationService.answer.mockResolvedValue({ success: true, changed: true, view: view('confirmed') });
  open();

  expect(await screen.findByRole('heading', { name: '¿Puedes dar esta tutoría?' })).toBeInTheDocument();
  for (const text of ['Cálculo', 'Laura', 'Integrales', /10 de febrero/i, /10:00/]) expect(screen.getByText(text)).toBeInTheDocument();
  expect(TutorConfirmationService.answer).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Confirmar tutoría' }));
  expect(await screen.findByRole('heading', { name: '¡Tutoría confirmada!' })).toBeInTheDocument();
  expect(TutorConfirmationService.answer).toHaveBeenCalledWith('tok', { answer: 'confirm', reason: '' });
  expect(screen.queryByRole('button', { name: 'Confirmar tutoría' })).not.toBeInTheDocument();
});

it('the Denegar of the email opens the question, with an optional reason, and declines nothing by itself', async () => {
  TutorConfirmationService.answer.mockResolvedValue({ success: true, changed: true, view: view('declined') });
  open({ startDeclining: true });

  fireEvent.change(await screen.findByLabelText('¿Por qué no puedes? (opcional)'), { target: { value: ' Tengo un parcial ' } });
  expect(TutorConfirmationService.answer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Sí, denegar tutoría' }));

  expect(await screen.findByRole('heading', { name: 'Denegaste la tutoría' })).toBeInTheDocument();
  expect(TutorConfirmationService.answer).toHaveBeenCalledWith('tok', { answer: 'decline', reason: 'Tengo un parcial' });
});

it.each([
  ['confirmed', '¡Tutoría confirmada!', /Ya la habías confirmado/],
  ['declined', 'Denegaste la tutoría', /Ya la habías denegado/],
  ['canceled', 'Esta tutoría se canceló', /No tienes que responder/],
  ['expired', 'Se acabó el tiempo para responder', /Ya no puedes confirmar ni denegar/],
  ['reassigned', 'Esta tutoría ya no es tuya', /a otro tutor/],
])('%s: says so and offers no answer', async (state, title, body) => {
  TutorConfirmationService.preview.mockResolvedValue({ success: true, view: view(state) });
  open();
  expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  expect(screen.getByText(body)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /confirmar|denegar/i })).not.toBeInTheDocument();
});

it('answered meanwhile somewhere else: shows how it ended up', async () => {
  TutorConfirmationService.preview.mockResolvedValueOnce({ success: true, view: view('pending') })
    .mockResolvedValueOnce({ success: true, view: view('declined') });
  TutorConfirmationService.answer.mockResolvedValue({ success: false, code: 'ALREADY_ANSWERED' });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar tutoría' }));
  expect(await screen.findByText(/Ya la habías denegado/)).toBeInTheDocument();
});

it('a broken link and a failed load are told apart, and a failed answer can be tried again', async () => {
  TutorConfirmationService.preview.mockResolvedValueOnce({ success: false, code: 'NOT_FOUND' });
  const { unmount } = open();
  expect(await screen.findByRole('heading', { name: 'Este enlace no funciona' })).toBeInTheDocument();
  unmount();

  TutorConfirmationService.preview.mockResolvedValueOnce({ success: false, code: 'INTERNAL_ERROR' });
  TutorConfirmationService.answer.mockResolvedValue({ success: false, code: 'INTERNAL_ERROR' });
  open();
  fireEvent.click(await screen.findByRole('button', { name: /reintentar|intentar/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar tutoría' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No pudimos guardar tu respuesta'));
  expect(screen.getByRole('button', { name: 'Confirmar tutoría' })).toBeEnabled();
});
