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
const BETO = { id: 'beto', name: 'Beto Tutor', profilePictureUrl: null, rating: 0, reviewCount: 0, overallRating: 0, overallReviewCount: 0 };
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

const card = (name) => screen.getByRole('heading', { level: 4, name }).closest('li');
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  useAuth.mockReturnValue({ user: { isLoggedIn: true }, loading: false });
  AvailabilityService.getCourseAvailability.mockResolvedValue(AVAILABILITY);
});

it('shows one card per tutor with their rating and their hours of the first day', async () => {
  renderView();

  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(AvailabilityService.getCourseAvailability).toHaveBeenCalledWith(COURSE_ID);
  expect(chips()).toEqual([
    `Agendar ${range(DAY1_A, 60)} con Ana Tutora`,
    `Agendar ${range(DAY1_A, 60)} con Beto Tutor`,
    `Agendar ${range(DAY1_B, 60)} con Beto Tutor`,
  ]);
  expect(card('Ana Tutora')).toHaveTextContent('4.8(5 reseñas)');
  expect(card('Beto Tutor')).toHaveTextContent('Nuevo en Calico');
  const days = within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button');
  expect(days).toHaveLength(2);
  expect(days[0]).toHaveAttribute('aria-pressed', 'true');
});

it('a tutor with reviews only in other courses shows those, not "Nuevo"', async () => {
  const tutors = [ANA, { ...BETO, overallRating: 4.6, overallReviewCount: 26 }];
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, tutors });
  renderView();

  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(card('Beto Tutor')).toHaveTextContent('4.6en otras materias (26)');
  expect(card('Beto Tutor')).not.toHaveTextContent('Nuevo');
});

it('a longer session only shows the tutors who accept it, with the matching end time', async () => {
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });

  fireEvent.click(screen.getByRole('button', { name: '1 h 30' }));

  expect(chips()).toEqual([`Agendar ${range(DAY1_A, 90)} con Ana Tutora`]);
});

it("another day shows that day's hours", async () => {
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });

  const days = within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button');
  fireEvent.click(days[1]);

  expect(chips()).toEqual([`Agendar ${range(DAY2, 60)} con Ana Tutora`]);
});

it('a tutor without hours that day goes last and offers their next day', async () => {
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });
  const days = within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button');
  fireEvent.click(days[1]);

  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Ana Tutora', 'Beto Tutor']);
  expect(card('Beto Tutor')).toHaveTextContent('Sin horas libres este día.');
  fireEvent.click(within(card('Beto Tutor')).getByRole('button', { name: /^Ver / }));

  expect(days[0]).toHaveAttribute('aria-pressed', 'true');
  expect(chips()).toHaveLength(3);
});

it('the time of day narrows the hours', async () => {
  const at = (hour) => new Date(2030, 2, 4, hour).toISOString(); // local, like the filter
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    ...AVAILABILITY,
    slots: [9, 12, 18].map((hour) => ({ startTimestamp: at(hour), options: [{ tutorId: 'ana', durations: [60] }] })),
  });
  renderView();
  await screen.findAllByRole('button', { name: /con Ana Tutora/ });

  for (const [name, hour] of [['Mañana', 9], ['Tarde', 12], ['Noche', 18]]) {
    press(name);
    expect(chips()).toEqual([`Agendar ${range(at(hour), 60)} con Ana Tutora`]);
  }
  press('Todo el día');
  expect(chips()).toHaveLength(3);
});

it('with many hours shows the first ones and opens the rest', async () => {
  const slots = Array.from({ length: 12 }, (_, i) => ({
    startTimestamp: new Date(2030, 2, 4, 8 + i).toISOString(), options: [{ tutorId: 'ana', durations: [60] }],
  }));
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, slots });
  renderView();
  await screen.findAllByRole('button', { name: /con Ana Tutora/ });

  expect(chips()).toHaveLength(7);
  press('+5 más: ver todas las horas de Ana Tutora');
  expect(chips()).toHaveLength(12);
  expect(screen.getByRole('button', { name: /^Agendar 15:00/ })).toHaveFocus();
});

it('coming back from a profile keeps the day and the length', async () => {
  const { unmount } = renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });
  fireEvent.click(within(screen.getByRole('group', { name: 'Días con horarios' })).getAllByRole('button')[1]);
  press('1 h 30');
  unmount();

  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(chips()).toEqual([`Agendar ${range(DAY2, 90)} con Ana Tutora`]);
});

it('tapping an hour books it with that tutor', async () => {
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
  await screen.findByRole('button', { name: /con Ana Tutora/ });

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

it('with tutors but no free hours, still shows who they are and their profile', async () => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, slots: [] });
  renderView();

  expect(await screen.findByText('Por ahora nadie tiene horarios para esta materia')).toBeInTheDocument();
  expect(card('Ana Tutora')).toHaveTextContent('Sin horas libres por ahora.');
  expect(screen.getByRole('link', { name: 'Ver perfil de Ana Tutora' })).toBeInTheDocument();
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
  expect(card('Ana Tutora')).toHaveTextContent('$50000 por 1 h');
  expect(card('Beto Tutor')).toHaveTextContent('$45000 por 1 h');

  press('1 h 30');
  expect(card('Ana Tutora')).toHaveTextContent('$75000 por 1 h 30');
});

it.each([[45000, true], [50000, false]])('the package block shows a price per hour only if every tutor charges the same (%i)', async (price, shown) => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    ...AVAILABILITY,
    tutors: [{ ...ANA, acceptsPackages: true, pricePerHour: 45000 }, { ...BETO, acceptsPackages: true, pricePerHour: price }],
  });
  renderView();
  await screen.findByRole('button', { name: /con Ana Tutora/ });
  expect(screen.queryByTestId('package-offer')).toBeNull();
  press('Paga hasta 20 % menos con un paquete');
  const offer = screen.getByTestId('package-offer');
  expect(offer.textContent.includes('$40500')).toBe(shown); // 45.000 − 10 %
});
