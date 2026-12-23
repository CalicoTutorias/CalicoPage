import { render, screen, fireEvent, within } from '@testing-library/react';
import CourseAvailability from '@/app/components/CourseAvailability/CourseAvailability';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { useAuth } from '@/app/context/SecureAuthContext';
import { savePendingBooking } from '@/app/services/utils/pendingBooking';

// Real Spanish strings, with {var} interpolation.
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      locale: 'es',
      formatCurrency: (n) => `$${n}`,
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
    }),
  };
});

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getCourseAvailability: jest.fn() },
}));
jest.mock('@/app/services/utils/pendingBooking', () => ({
  savePendingBooking: jest.fn(),
  clearPendingBooking: jest.fn(),
}));
jest.mock('@/app/components/AuthModal/AuthModal', () => ({
  __esModule: true,
  default: ({ isOpen, bookingUrl }) => (isOpen ? <div role="dialog" data-booking-url={bookingUrl} /> : null),
}));
jest.mock('@/app/components/NotifyMeButton/NotifyMeButton', () => ({
  __esModule: true,
  default: ({ courseId }) => <button type="button" data-course-id={courseId}>Avísame</button>,
}));

const COURSE_ID = 'course-1';
const ANA = { id: 'ana', name: 'Ana Tutora', profilePictureUrl: null, rating: 4.8, reviewCount: 5 };
const BETO = { id: 'beto', name: 'Beto Tutor', profilePictureUrl: null, rating: 0, reviewCount: 0 };
// Two hours on one day, one on the next (12:00 and 13:00 UTC stay on the
// same local day in any zone the suite could run in).
const DAY1_A = '2030-03-04T12:00:00.000Z';
const DAY1_B = '2030-03-04T13:00:00.000Z';
const DAY2 = '2030-03-05T12:00:00.000Z';
const AVAILABILITY = {
  success: true,
  tutors: [ANA, BETO],
  slots: [
    { startTimestamp: DAY1_A, options: [{ tutorId: 'ana', durations: [60, 90, 120] }, { tutorId: 'beto', durations: [60] }] },
    { startTimestamp: DAY1_B, options: [{ tutorId: 'beto', durations: [60] }] },
    { startTimestamp: DAY2, options: [{ tutorId: 'ana', durations: [60, 90] }] },
  ],
};

const clock = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const range = (iso, minutes) => `${clock.format(new Date(iso))} – ${clock.format(new Date(Date.parse(iso) + minutes * 60_000))}`;
const chips = () => screen.queryAllByRole('button', { name: /^Agendar / }).map((b) => b.getAttribute('aria-label'));

function renderView() {
  return render(<CourseAvailability courseId={COURSE_ID} courseName="Cálculo" />);
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.mockReturnValue({ user: { isLoggedIn: true }, loading: false });
  AvailabilityService.getCourseAvailability.mockResolvedValue(AVAILABILITY);
});

it('lists each hour of the first day with the tutors who can give it and their rating in the course', async () => {
  renderView();

  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(AvailabilityService.getCourseAvailability).toHaveBeenCalledWith(COURSE_ID);
  expect(chips()).toEqual([
    `Agendar ${range(DAY1_A, 60)} con Ana Tutora (4.8 de 5 en esta materia, 5 reseñas)`,
    `Agendar ${range(DAY1_A, 60)} con Beto Tutor (Nuevo)`,
    `Agendar ${range(DAY1_B, 60)} con Beto Tutor (Nuevo)`,
  ]);
  const days = within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button');
  expect(days).toHaveLength(2);
  expect(days[0]).toHaveAttribute('aria-pressed', 'true');
});

it('a longer session only shows the tutors who accept it, with the matching end time', async () => {
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });

  fireEvent.click(screen.getByRole('button', { name: '1 h 30' }));

  expect(chips()).toEqual([`Agendar ${range(DAY1_A, 90)} con Ana Tutora (4.8 de 5 en esta materia, 5 reseñas)`]);
});

it("another day shows that day's hours", async () => {
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });

  const days = within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button');
  fireEvent.click(days[1]);

  expect(chips()).toEqual([`Agendar ${range(DAY2, 60)} con Ana Tutora (4.8 de 5 en esta materia, 5 reseñas)`]);
});

it('tapping a tutor books that hour with them', async () => {
  renderView();
  fireEvent.click((await screen.findAllByRole('button', { name: /con Beto Tutor/ }))[0]);

  expect(mockPush).toHaveBeenCalledTimes(1);
  const url = new URL(mockPush.mock.calls[0][0], 'http://localhost');
  expect(url.pathname).toBe('/home/agendar');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    tutorId: 'beto',
    courseId: COURSE_ID,
    start: DAY1_A,
    end: '2030-03-04T13:00:00.000Z',
    tutorName: 'Beto Tutor',
    course: 'Cálculo',
    location: 'Virtual',
  });
  expect(savePendingBooking).not.toHaveBeenCalled();
});

it('an anonymous visitor keeps the choice and is asked to sign in', async () => {
  useAuth.mockReturnValue({ user: { isLoggedIn: false }, loading: false });
  renderView();
  fireEvent.click(await screen.findByRole('button', { name: /con Ana Tutora/ }));

  expect(mockPush).not.toHaveBeenCalled();
  const bookingUrl = savePendingBooking.mock.calls[0][0];
  expect(bookingUrl).toMatch(/^\/home\/agendar\?tutorId=ana&/);
  expect(screen.getByRole('dialog')).toHaveAttribute('data-booking-url', bookingUrl);
});

it("links each tutor's profile with the course", async () => {
  renderView();
  await screen.findByText('Tutores de esta materia');

  const links = screen.getAllByRole('link');
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    `/home/buscar-tutores/tutor/ana?courseId=${COURSE_ID}`,
    `/home/buscar-tutores/tutor/beto?courseId=${COURSE_ID}`,
  ]);
});

it('with no hours, says so and offers the "Avísame" alert', async () => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({ success: true, tutors: [], slots: [] });
  renderView();

  expect(await screen.findByText('Por ahora nadie tiene horarios para esta materia')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Avísame' })).toHaveAttribute('data-course-id', COURSE_ID);
  expect(chips()).toEqual([]);
});

it('after an error, "Reintentar" loads the hours again', async () => {
  AvailabilityService.getCourseAvailability
    .mockResolvedValueOnce({ success: false, tutors: [], slots: [] })
    .mockResolvedValueOnce(AVAILABILITY);
  renderView();

  expect(await screen.findByText('No pudimos cargar los horarios.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  expect(await screen.findByRole('button', { name: /con Ana Tutora/ })).toBeInTheDocument();
  expect(AvailabilityService.getCourseAvailability).toHaveBeenCalledTimes(2);
});

it('each tutor shows what the session costs with them, and the total follows the length', async () => {
  const tutors = [{ ...ANA, pricePerHour: 50000 }, { ...BETO, pricePerHour: 45000 }];
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, tutors });
  const onTutorsLoaded = jest.fn();
  render(<CourseAvailability courseId={COURSE_ID} courseName="Cálculo" onTutorsLoaded={onTutorsLoaded} />);

  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(onTutorsLoaded).toHaveBeenCalledWith(tutors);
  expect(chips()[0]).toBe(`Agendar ${range(DAY1_A, 60)} con Ana Tutora (4.8 de 5 en esta materia, 5 reseñas), $50000`);
  expect(chips()[1]).toContain('Beto Tutor (Nuevo), $45000');
  expect(screen.getByRole('link', { name: /Ana Tutora/ })).toHaveTextContent('$50000/h');

  fireEvent.click(screen.getByRole('button', { name: '1 h 30' }));
  expect(chips()[0]).toContain('$75000');
});

it.each([[45000, true], [50000, false]])('the package block shows a price per hour only if every tutor charges the same (%i)', async (price, shown) => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    ...AVAILABILITY,
    tutors: [{ ...ANA, acceptsPackages: true, pricePerHour: 45000 }, { ...BETO, acceptsPackages: true, pricePerHour: price }],
  });
  renderView();
  const offer = await screen.findByTestId('package-offer');
  expect(offer.textContent.includes('$40500')).toBe(shown); // 45.000 − 10 %
});
