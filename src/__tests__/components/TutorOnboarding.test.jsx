/** First-steps card on the tutor home (plan F9.4), with the real Spanish texts. */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TutorOnboarding from '@/app/components/TutorOnboarding/TutorOnboarding';
import { TutorOnboardingService } from '@/app/services/core/TutorOnboardingService';
import routes from '@/routes';
import { ONBOARDING_STEPS } from '@/shared/tutors/onboarding';

jest.mock('@/app/services/core/TutorOnboardingService', () => ({ TutorOnboardingService: { getMine: jest.fn(), check: jest.fn() } }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth.current }));
const mockAuth = { current: { user: null, loading: true } };
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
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
const answer = (...args) => TutorOnboardingService.getMine.mockResolvedValue(state(...args));
const card = () => screen.findByRole('region', { name: 'Tus primeros pasos' });

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  mockAuth.current = { user: null, loading: true };
  window.history.replaceState(null, '', '/tutor/inicio');
});

it('checks off what is done and links each missing step to where it is fixed', async () => {
  answer(['calendar', 'photo', 'payoutKey']);
  render(<TutorOnboarding videos={{}} />);

  const region = await card();
  expect(within(region).getByText('6 de 9 listos')).toBeInTheDocument();
  expect(within(region).getAllByText('Listo')).toHaveLength(6);
  const hrefs = within(region).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
  expect(hrefs).toEqual([
    ['Conectar', '/tutor/disponibilidad'],
    ['Subir foto', '/home/profile#profile-photo'],
    ['Agregar llave', '/home/profile#sobre-mi'],
  ]);
});

it('states the rules with the figures the server charges with, and "Entendido" checks them off', async () => {
  answer(['rules', 'photo']);
  render(<TutorOnboarding />);
  const region = await card();
  const rules = within(region).getAllByRole('listitem').map((li) => li.textContent).join(' ');
  expect(rules).toContain('desde 10 % menos hasta 25 % más del precio recomendado. Recibes el 80%');
  expect(rules).toContain('10 % desde 3 horas, 15 % desde 6 y 20 % desde 12');
  expect(rules).toContain('desde 12 horas, Calico pone 5 de esos 20 puntos');
  expect(rules).toContain('hasta 6 horas antes. Si no llegas, en tu próxima tutoría Calico se queda con el 30% en vez del 20%');
  expect(rules).toMatch(/cámara prendida, de principio a fin. Es obligatorio, sobre todo en los repasos/);
  expect(rules).not.toMatch(/\{\w+\}/);

  const refreshed = jest.fn();
  window.addEventListener('availability-updated', refreshed, { once: true });
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
  expect(await screen.findByText('8 de 9 listos')).toBeInTheDocument();
  expect(TutorOnboardingService.check).toHaveBeenCalledWith('rules');
  expect(refreshed).toHaveBeenCalled();
});

it('says the camera rule in one line until the first restart, when it becomes a step', async () => {
  answer(['photo']);
  const first = render(<TutorOnboarding />);
  await card();
  expect(screen.getByText(/cámara prendida, de principio a fin/)).toBeInTheDocument();
  first.unmount();

  answer(['photo'], { restartedAt: '2027-07-15T12:00:00.000Z' });
  render(<TutorOnboarding />);
  await card();
  expect(screen.queryByText(/cámara prendida, de principio a fin/)).not.toBeInTheDocument();
});

it('goes away once everything is done', async () => {
  answer([]);
  const { container } = render(<TutorOnboarding />);
  await waitFor(() => expect(TutorOnboardingService.getMine).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

it('shows the short notice when only the description is missing', async () => {
  answer(['bio']);
  render(<TutorOnboarding />);
  expect(await screen.findByRole('complementary', { name: 'Escribe tu descripción' })).toBeInTheDocument();
  expect(screen.queryByText('Tus primeros pasos')).not.toBeInTheDocument();
});

it('asks to reconnect a calendar Google disconnected', async () => {
  answer(['calendar'], { calendarNeedsReconnect: true });
  render(<TutorOnboarding />);
  expect(await screen.findByText('Vuelve a conectar Google Calendar')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reconectar' })).toHaveAttribute('href', '/tutor/disponibilidad');
});

it('folds into one line and remembers it on the next visit', async () => {
  answer(['photo', 'bio']);
  const first = render(<TutorOnboarding />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ocultar los pasos' }));
  expect(screen.queryByRole('link', { name: 'Subir foto' })).not.toBeInTheDocument();
  expect(screen.getByText('7 de 9 listos')).toBeVisible();
  first.unmount();

  render(<TutorOnboarding />);
  const open = await screen.findByRole('button', { name: 'Ver los pasos' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(open);
  expect(screen.getByRole('link', { name: 'Subir foto' })).toBeInTheDocument();
});

it('opening a video checks it off, and it can be watched again', async () => {
  answer(['howToUse', 'photo']);
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  render(<TutorOnboarding videos={VIDEOS} />);
  await card();
  expect(screen.getByRole('link', { name: 'Ver otra vez' })).toHaveAttribute('href', VIDEOS.principles);

  const video = screen.getByRole('link', { name: 'Ver video' });
  expect(video).toHaveAttribute('href', VIDEOS.howToUse);
  expect(video).toHaveAttribute('target', '_blank');
  fireEvent.click(video);
  await waitFor(() => expect(screen.getAllByRole('link', { name: 'Ver otra vez' })).toHaveLength(2));
  expect(TutorOnboardingService.check).toHaveBeenCalledWith('howToUse');
});

it('shows the cover of the principles video, which opens it and checks it off', async () => {
  answer(['principles', 'photo']);
  TutorOnboardingService.check.mockResolvedValue(state(['photo']));
  render(<TutorOnboarding videos={VIDEOS} />);
  const cover = (await card()).querySelector('a[aria-hidden="true"]');
  expect(cover).toHaveAttribute('href', VIDEOS.principles);
  fireEvent.click(cover);
  await waitFor(() => expect(TutorOnboardingService.check).toHaveBeenCalledWith('principles'));
});

it('says so when a step could not be saved', async () => {
  answer(['rules']);
  TutorOnboardingService.check.mockResolvedValue(null);
  render(<TutorOnboarding />);
  fireEvent.click(await screen.findByRole('button', { name: 'Entendido' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos guardar este paso');
  expect(screen.getByText('8 de 9 listos')).toBeInTheDocument();
});

it('opens again after a semester restart, even if it was folded before', async () => {
  answer(['photo', 'rules']);
  const first = render(<TutorOnboarding />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ocultar los pasos' }));
  first.unmount();

  answer(['photo', 'rules'], { restartedAt: '2027-07-15T12:00:00.000Z' });
  render(<TutorOnboarding />);
  expect(await screen.findByRole('button', { name: 'Ocultar los pasos' })).toBeInTheDocument();
});

it.each([
  ['answers nothing', () => TutorOnboardingService.getMine.mockResolvedValue(null)],
  ['throws', () => TutorOnboardingService.getMine.mockRejectedValue(new Error('red'))],
])('shows nothing when the server %s', async (_, arrange) => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  arrange();
  const { container } = render(<TutorOnboarding />);
  await waitFor(() => expect(TutorOnboardingService.getMine).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
  log.mockRestore();
});

describe('preview as a new tutor', () => {
  beforeEach(() => {
    answer([]);
    window.history.replaceState(null, '', routes.TUTOR_FIRST_STEPS_PREVIEW);
  });

  it('shows an admin every step missing, and neither reads nor saves theirs', async () => {
    mockAuth.current = { user: { isAdmin: true } };
    render(<TutorOnboarding videos={VIDEOS} />);
    expect(await screen.findByRole('note')).toHaveTextContent('Vista previa');
    expect(screen.getByText('0 de 9 listos')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('link', { name: 'Ver video' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar los pasos' }));
    expect(screen.getByText('2 de 9 listos')).toBeInTheDocument();
    expect(TutorOnboardingService.getMine).not.toHaveBeenCalled();
    expect(TutorOnboardingService.check).not.toHaveBeenCalled();
    expect(window.localStorage).toHaveLength(0);
  });

  it('anyone else sees their own steps', async () => {
    mockAuth.current = { user: { isAdmin: false } };
    answer(['photo']);
    render(<TutorOnboarding videos={VIDEOS} />);
    await card();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByText('8 de 9 listos')).toBeInTheDocument();
  });
});
