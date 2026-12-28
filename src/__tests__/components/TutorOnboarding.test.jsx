/** The first steps of a tutor (plan F9.4): the card itself. When it is shown is in TutorHome.steps.test, with the real Spanish texts. */

import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TutorOnboarding, { NewStepCard, firstDay } from '@/app/components/TutorOnboarding/TutorOnboarding';
import { TutorOnboardingService } from '@/app/services/core/TutorOnboardingService';
import { ONBOARDING_STEPS } from '@/shared/tutors/onboarding';

jest.mock('@/app/services/core/TutorOnboardingService', () => ({ TutorOnboardingService: { getMine: jest.fn(), check: jest.fn() } }));
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      locale: 'es',
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
      formatDate: (value, options) => new Date(value).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', ...options }),
    }),
  };
});

const VIDEOS = { howToUse: 'https://youtu.be/x', principles: 'https://youtu.be/y' };
const state = (missing, extra = {}) => ({
  steps: ONBOARDING_STEPS.map((id) => ({ id, done: !missing.includes(id) })),
  calendarNeedsReconnect: false,
  restartedAt: null,
  ...extra,
});

/** Keeps the steps, as the tutor home does. */
function Steps({ initial, ...props }) {
  const [onboarding, setOnboarding] = useState(initial);
  return <TutorOnboarding videos={VIDEOS} {...props} onboarding={onboarding} onChange={setOnboarding} />;
}
const show = (initial, props) => render(<Steps initial={initial} {...props} />);
const step = (name) => screen.getByRole('button', { name });

beforeEach(() => jest.clearAllMocks());

it('shows the missing steps with only the next one open, and folds away what is done', () => {
  show(state(['calendar', 'photo', 'payoutKey']));

  expect(screen.getByText('6 de 9 listos')).toBeInTheDocument();
  expect(step('Conecta Google Calendar')).toHaveAttribute('aria-expanded', 'true');
  expect(step('Sube tu foto')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('link', { name: 'Conectar' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Subir foto' })).not.toBeInTheDocument();

  const done = screen.getByText('Pasos listos (6)').closest('details');
  expect(done).not.toHaveAttribute('open');
  expect(within(done).getAllByRole('listitem', { hidden: true })).toHaveLength(6);
});

it('opens one step at a time and one is always open', () => {
  show(state(['calendar', 'photo']));
  fireEvent.click(step('Sube tu foto'));
  expect(step('Sube tu foto')).toHaveAttribute('aria-expanded', 'true');
  expect(step('Conecta Google Calendar')).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(step('Sube tu foto'));
  expect(step('Sube tu foto')).toHaveAttribute('aria-expanded', 'true');
});

it.each([
  ['courses', 'Ir a Materias', '/tutor/materias'],
  ['calendar', 'Conectar', '/tutor/disponibilidad'],
  ['availability', 'Ir a Disponibilidad', '/tutor/disponibilidad'],
  ['photo', 'Subir foto', '/home/profile#profile-photo'],
  ['bio', 'Escribirla', '/home/profile#sobre-mi'],
  ['payoutKey', 'Agregar llave', '/home/profile#sobre-mi'],
])('links the step "%s" to where it is done', (id, name, href) => {
  show(state([id]));
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
});

it('says that only the description is optional', () => {
  show(state(['photo', 'bio']));
  expect(step(/Escribe tu descripción/)).toHaveTextContent('Recomendado');
  expect(step(/Sube tu foto/)).not.toHaveTextContent('Recomendado');
});

it('explains the hours, Google Calendar and the updates in the schedule step', () => {
  show(state(['availability']));
  const titles = [...screen.getByRole('region').querySelectorAll('li > strong')].map((el) => el.textContent);
  expect(titles).toEqual(['Tú pones las horas.', 'Google Calendar es opcional.', 'Se actualiza solo.']);
});

it('states the rules with the figures the server charges with, and "Entendido" checks them off', async () => {
  show(state(['rules', 'photo']));
  const rules = screen.getAllByRole('listitem').map((li) => li.textContent).join(' ');
  expect(rules).toContain('desde 10 % menos hasta 25 % más del precio recomendado. Recibes el 80%');
  expect(rules).toContain('10 % desde 3 horas, 15 % desde 6 y 20 % desde 12');
  expect(rules).toContain('desde 12 horas, Calico pone 5 de esos 20 puntos');
  expect(rules).toContain('hasta 6 horas antes. Si no llegas, en tu próxima tutoría Calico se queda con el 30% en vez del 20%');
  expect(rules).toMatch(/cámara prendida, de principio a fin. Es obligatorio, sobre todo en los repasos/);
  expect(rules).not.toMatch(/\{\w+\}/);

  const refreshed = jest.fn();
  window.addEventListener('availability-updated', refreshed, { once: true });
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  fireEvent.click(step('Entendido'));
  expect(await screen.findByText('8 de 9 listos')).toBeInTheDocument();
  expect(TutorOnboardingService.check).toHaveBeenCalledWith('rules');
  expect(refreshed).toHaveBeenCalled();
  // The pressed button is gone: the keyboard is on the next step.
  expect(step('Sube tu foto')).toHaveAttribute('aria-expanded', 'true');
  expect(step('Sube tu foto')).toHaveFocus();
});

it('says the camera rule in one line until the first restart, when it becomes a step', () => {
  const first = show(state(['photo']));
  expect(screen.getByText(/cámara prendida, de principio a fin/)).toBeInTheDocument();
  first.unmount();

  show(state(['photo'], { restartedAt: '2027-07-15T12:00:00.000Z' }));
  expect(screen.queryByText(/cámara prendida, de principio a fin/)).not.toBeInTheDocument();
});

it('asks to reconnect a calendar Google disconnected', () => {
  show(state(['calendar'], { calendarNeedsReconnect: true }));
  expect(step('Vuelve a conectar Google Calendar')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reconectar' })).toHaveAttribute('href', '/tutor/disponibilidad');
});

it('says why students do not find them, and offers more hours when no step does', () => {
  show(state(['photo']), {
    availability: {
      status: 'low', hours: 2, hasAnyBlocks: true, minListingHours: 3, windowDays: 7,
      isListed: false, hiddenReasons: ['photo', 'availability'],
    },
  });
  expect(screen.getByText(/no te encuentran en las búsquedas/)).toHaveTextContent(
    'Te falta subir tu foto y tener al menos 3 h libres en los próximos 7 días',
  );
  expect(screen.getByRole('link', { name: 'Agregar horas' })).toHaveAttribute('href', '/tutor/disponibilidad');
});

it('opening a video checks it off, and it can be watched again', async () => {
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  show(state(['howToUse', 'photo']));
  const again = () => screen.getAllByRole('link', { name: 'Ver otra vez', hidden: true });
  expect(again()).toHaveLength(1);
  expect(again()[0]).toHaveAttribute('href', VIDEOS.principles);

  const video = screen.getByRole('link', { name: 'Ver video' });
  expect(video).toHaveAttribute('href', VIDEOS.howToUse);
  expect(video).toHaveAttribute('target', '_blank');
  fireEvent.click(video);
  await waitFor(() => expect(again()).toHaveLength(2));
  expect(TutorOnboardingService.check).toHaveBeenCalledWith('howToUse');
});

it('shows the cover of the principles video, which opens it and checks it off', async () => {
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  show(state(['principles', 'photo']));
  const cover = screen.getByRole('region').querySelector('a[aria-hidden="true"]');
  expect(cover).toHaveAttribute('href', VIDEOS.principles);
  fireEvent.click(cover);
  expect(await screen.findByText('8 de 9 listos')).toBeInTheDocument();
  expect(TutorOnboardingService.check).toHaveBeenCalledWith('principles');
});

it.each([
  ['answers nothing', () => TutorOnboardingService.check.mockResolvedValue(null)],
  ['throws', () => TutorOnboardingService.check.mockRejectedValue(new Error('red'))],
])('says so when a step could not be saved because the server %s', async (_, arrange) => {
  arrange();
  show(state(['rules']));
  fireEvent.click(step('Entendido'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos guardar este paso');
  expect(screen.getByText('8 de 9 listos')).toBeInTheDocument();
});

it('in the preview it checks steps off without saving anything', () => {
  show(firstDay(VIDEOS), { preview: true });
  expect(screen.getByRole('note')).toHaveTextContent('Vista previa');
  expect(screen.getByText('0 de 9 listos')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Ver video' }));
  fireEvent.click(step('Lee cómo funciona Calico este semestre'));
  fireEvent.click(step('Entendido'));
  expect(screen.getByText('2 de 9 listos')).toBeInTheDocument();
  expect(TutorOnboardingService.check).not.toHaveBeenCalled();
});

describe('NewStepCard', () => {
  it('says that the step is new and its last day', () => {
    render(<NewStepCard id="payoutKey" dueBy="2027-03-05" onChange={() => {}} />);
    expect(screen.getByRole('region', { name: 'Agrega tu llave Bre-B' })).toHaveTextContent('Paso nuevo, hasta el 5 de marzo');
    expect(screen.getByRole('link', { name: 'Agregar llave' })).toBeInTheDocument();
  });

  it('without a last day it only says that it is new, and it can be checked off', async () => {
    const onChange = jest.fn();
    const saved = state([]);
    TutorOnboardingService.check.mockResolvedValue(saved);
    render(<NewStepCard id="rules" onChange={onChange} />);
    expect(screen.getByText('Paso nuevo')).toBeInTheDocument();
    fireEvent.click(step('Entendido'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(saved));
  });
});
