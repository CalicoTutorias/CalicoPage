import { render, screen } from '@testing-library/react';
import TutorPreferences from '@/app/home/profile/_components/TutorPreferences';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import CalendarService from '@/app/services/integrations/CalendarService';

// Real Spanish strings, with {var} interpolation.
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
    }),
  };
});

jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getMySchedule: jest.fn() },
}));

jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true, default: { checkConnection: jest.fn() },
}));

beforeEach(() => CalendarService.checkConnection.mockResolvedValue({ connected: false, status: 'not_connected' }));

const valueOf = (label) => screen.getByText(label).nextElementSibling;

it('shows the preferences the tutor saved in Disponibilidad', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({
    success: true,
    schedule: { maxSessionMinutes: 90, maxHoursPerDay: 3, maxGroupSize: 4, acceptsPackages: false },
  });
  render(<TutorPreferences />);

  expect(await screen.findByText('Hasta 1 h 30')).toBeInTheDocument();
  expect(valueOf('Duración máxima')).toHaveTextContent('Hasta 1 h 30');
  expect(valueOf('Horas por día')).toHaveTextContent('Hasta 3 h');
  expect(valueOf('Tutorías grupales')).toHaveTextContent('Hasta 4 personas');
  expect(valueOf('Paquetes de horas')).toHaveTextContent('No los aceptas');
});

it('shows the booking defaults to a tutor who never saved preferences', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  render(<TutorPreferences />);

  expect(await screen.findByText('Hasta 2 h')).toBeInTheDocument();
  expect(valueOf('Horas por día')).toHaveTextContent('Hasta 5 h');
  expect(valueOf('Tutorías grupales')).toHaveTextContent('Hasta 6 personas');
  expect(valueOf('Paquetes de horas')).toHaveTextContent(/^Los aceptas$/);
});

it('says "Solo individuales" when the tutor takes one person', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({
    success: true,
    schedule: { maxSessionMinutes: 60, maxHoursPerDay: 2, maxGroupSize: 1 },
  });
  render(<TutorPreferences />);

  expect(await screen.findByText('Solo individuales')).toBeInTheDocument();
  expect(valueOf('Duración máxima')).toHaveTextContent('Solo 1 h');
});

it('links to Disponibilidad, where the preferences are edited', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  render(<TutorPreferences />);

  expect(screen.getByRole('region', { name: 'Configuración de tutorías' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Cambiar en Disponibilidad/ })).toHaveAttribute('href', '/tutor/disponibilidad/configuracion');
  await screen.findByText('Hasta 2 h');
});

it('says so when the preferences cannot be loaded, instead of showing defaults', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({ success: false, schedule: null });
  render(<TutorPreferences />);

  expect(await screen.findByText('No pudimos cargar tus preferencias.')).toBeInTheDocument();
  expect(screen.queryByText('Duración máxima')).not.toBeInTheDocument();
});

it.each([
  [{ connected: true, status: 'connected' }, 'Conectado'],
  [{ connected: false, status: 'not_connected' }, 'Sin conectar'],
  [{ connected: false, status: 'error' }, 'No lo pudimos revisar'],
])('says how Google Calendar is, without taking a failure for disconnected', async (connection, text) => {
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  CalendarService.checkConnection.mockResolvedValue(connection);
  render(<TutorPreferences />);

  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(valueOf('Google Calendar')).toHaveTextContent(text);
});
