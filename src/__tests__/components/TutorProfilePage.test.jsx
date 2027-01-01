/** The public profile of a tutor: what it shows and its calendar, with the real booking path. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import TutorDetailPage from '@/app/home/buscar-tutores/tutor/[tutorId]/page';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { saveCourseChoice } from '@/app/services/utils/courseAvailabilityChoice';

jest.mock('@/lib/i18n', () => {
  const messages = jest.requireActual('@/lib/i18n/locales/es.json');
  const t = (key, vars = {}) =>
    String(key.split('.').reduce((node, part) => node?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  const i18n = { t, locale: 'es', formatCurrency: (n) => `$${n}`, formatDate: String };
  return { useI18n: () => i18n };
});
const mockPush = jest.fn();
let mockQuery = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useParams: () => ({ tutorId: 'ana' }),
  useSearchParams: () => new URLSearchParams(mockQuery),
}));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: { isLoggedIn: true }, loading: false }) }));
jest.mock('@/app/components/AuthModal/AuthModal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/components/TutorProfile/TutorReviewsSection', () => ({ __esModule: true, default: () => <p>Reseñas</p> }));
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getAvailabilitiesWithBookings: jest.fn() },
}));

const subject = (courseId, courseName, price) => ({ courseId, courseName, courseCode: '', complexity: 'Foundational', price, rating: 4.5, reviewCount: 2 });
const TUTOR = {
  id: 'ana', name: 'Ana Tutora', bio: 'Explico con ejercicios.', rating: 4.8, numReview: 12, numSessions: 30, acceptsPackages: true,
  subjects: [subject('c1', 'Cálculo', 40000), subject('c2', 'Física', 50000)],
};
const at = (day, hour, minute = 0) => new Date(2030, 2, day, hour, minute);
const HOURS = {
  slots: [
    { id: 'a', startDateTime: at(4, 8), endDateTime: at(4, 11) },
    { id: 'b', startDateTime: at(5, 8), endDateTime: at(5, 10) },
  ],
  bookedSessions: [{ startTimestamp: at(4, 9), endTimestamp: at(4, 10) }],
  bufferMinutes: 0,
  maxSessionMinutes: 120,
};

const hours = () => within(screen.getByRole('list', { name: 'Horarios Disponibles' })).getAllByRole('button').map((b) => b.textContent);

function open({ query = 'courseId=c1', tutor = TUTOR } = {}) {
  mockQuery = query;
  global.fetch = jest.fn().mockResolvedValue({ json: async () => (tutor ? { success: true, tutor } : { error: 'x' }) });
  render(<TutorDetailPage />);
}

beforeEach(() => {
  mockPush.mockReset();
  window.sessionStorage.clear();
  Element.prototype.scrollIntoView = jest.fn();
  AvailabilityService.getAvailabilitiesWithBookings.mockResolvedValue(HOURS);
});

it('shows who they are, each course with its price, and the calendar of the course of the link', async () => {
  open();
  expect(await screen.findByRole('heading', { level: 1, name: 'Ana Tutora' })).toBeInTheDocument();
  expect(screen.getByText('30 tutorías dadas')).toBeInTheDocument();
  expect(screen.getByText('Explico con ejercicios.')).toBeInTheDocument();
  expect(screen.getByText('$40000/h')).toBeInTheDocument();
  expect(screen.getByText('$50000/h')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cálculo' })).toHaveAttribute('aria-pressed', 'true');

  await screen.findByRole('grid');
  expect(hours()).toEqual(['08:00 – 09:00$40000Agendar', '10:00 – 11:00$40000Agendar']); // 9:00 is taken
  expect(screen.getByRole('link', { name: 'Volver a los horarios' })).toHaveAttribute('href', '/home/buscar-tutores?courseId=c1');
});

it('another course changes the price and what is booked', async () => {
  open();
  await screen.findByRole('grid');
  fireEvent.click(screen.getByRole('button', { name: 'Física' }));
  expect(hours()[0]).toBe('08:00 – 09:00$50000Agendar');

  fireEvent.click(screen.getByRole('button', { name: /^08:00/ }));
  const url = new URL(mockPush.mock.calls[0][0], 'http://localhost');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    tutorId: 'ana', courseId: 'c2', start: at(4, 8).toISOString(), end: at(4, 9).toISOString(),
    tutorName: 'Ana Tutora', course: 'Física', location: 'Virtual',
  });
});

it('keeps the length and the day chosen in the calendar of the course', async () => {
  saveCourseChoice('c1', { day: '2030-03-05', minutes: 120, order: 'price' });
  open();
  await screen.findByRole('grid');
  expect(screen.getByRole('radio', { name: '2 h' })).toBeChecked();
  expect(hours()).toEqual(['08:00 – 10:00$80000Agendar']);
});

it('without a course in the link asks for one; with only one, it is already chosen', async () => {
  open({ query: '' });
  expect(await screen.findByText('Elige una materia para ver sus horarios.')).toBeInTheDocument();
  expect(screen.queryByRole('grid')).toBeNull();
  document.body.innerHTML = '';
  open({ query: '', tutor: { ...TUTOR, subjects: TUTOR.subjects.slice(0, 1) } });
  expect(await screen.findByRole('grid')).toBeInTheDocument();
});

it('several hours are a package: its total, and the purchase with the first session chosen', async () => {
  open();
  await screen.findByRole('grid');
  fireEvent.click(screen.getByRole('radio', { name: '3 h o más' }));
  expect(hours()[0]).toContain('$108000 por 3 h');
  fireEvent.click(screen.getByRole('button', { name: /^08:00/ }));
  const url = new URL(mockPush.mock.calls[0][0], 'http://localhost');
  expect(url.pathname).toBe('/home/paquetes/comprar');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    tutorId: 'ana', courseId: 'c1', hours: '3', start: at(4, 8).toISOString(), end: at(4, 9).toISOString(),
  });
});

it('does not offer packages if the tutor does not accept them', async () => {
  open({ tutor: { ...TUTOR, acceptsPackages: false } });
  await screen.findByRole('grid');
  expect(screen.queryByRole('radio', { name: '3 h o más' })).toBeNull();
});

it('says when the tutor has no hours and when the profile cannot be loaded', async () => {
  AvailabilityService.getAvailabilitiesWithBookings.mockResolvedValue({ ...HOURS, slots: [] });
  open();
  expect(await screen.findByText('Este tutor no tiene horas libres por ahora')).toBeInTheDocument();
  document.body.innerHTML = '';
  open({ tutor: null });
  expect(await screen.findByRole('heading', { name: 'Tutor no disponible' })).toBeInTheDocument();
});
