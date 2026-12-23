/** First-steps card on the tutor home (plan F9.4), with the real Spanish texts. */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TutorOnboarding from '@/app/components/TutorOnboarding/TutorOnboarding';
import { TutorOnboardingService } from '@/app/services/core/TutorOnboardingService';
import { ONBOARDING_STEPS } from '@/shared/tutors/onboarding';

jest.mock('@/app/services/core/TutorOnboardingService', () => ({ TutorOnboardingService: { getMine: jest.fn() } }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: null, loading: true }) }));
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
    }),
  };
});

const answer = (missing, extra = {}) => TutorOnboardingService.getMine.mockResolvedValue({
  steps: ONBOARDING_STEPS.map((id) => ({ id, done: !missing.includes(id) })),
  calendarNeedsReconnect: false,
  ...extra,
});
const card = () => screen.findByRole('region', { name: 'Tus primeros pasos' });

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
});

it('checks off what is done and links each missing step to where it is fixed', async () => {
  answer(['calendar', 'photo', 'payoutKey']);
  render(<TutorOnboarding videos={{}} />);

  const region = await card();
  expect(within(region).getByText('3 de 6 listos')).toBeInTheDocument();
  expect(within(region).getAllByText('Listo')).toHaveLength(3);
  const hrefs = within(region).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
  expect(hrefs).toEqual([
    ['Conectar', '/tutor/disponibilidad'],
    ['Subir foto', '/home/profile#profile-photo'],
    ['Agregar llave', '/home/profile#sobre-mi'],
  ]);
});

it('states the camera rule', async () => {
  answer(['photo', 'bio']);
  render(<TutorOnboarding videos={{}} />);
  expect(within(await card()).getByText(/cámara prendida, de principio a fin. Es obligatorio, sobre todo en los repasos/)).toBeInTheDocument();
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
  expect(screen.getByText('4 de 6 listos')).toBeVisible();
  first.unmount();

  render(<TutorOnboarding />);
  const open = await screen.findByRole('button', { name: 'Ver los pasos' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(open);
  expect(screen.getByRole('link', { name: 'Subir foto' })).toBeInTheDocument();
});

it('shows a video only when it has a link', async () => {
  answer(['photo', 'bio']);
  const { rerender } = render(<TutorOnboarding videos={{ howToUse: null, principles: null }} />);
  await card();
  expect(screen.queryByText('Videos para empezar')).not.toBeInTheDocument();

  rerender(<TutorOnboarding videos={{ howToUse: 'https://youtu.be/x', principles: null }} />);
  expect(screen.getByRole('link', { name: 'Cómo usar la página' })).toHaveAttribute('href', 'https://youtu.be/x');
  expect(screen.queryByText('Los principios de Calico')).not.toBeInTheDocument();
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
