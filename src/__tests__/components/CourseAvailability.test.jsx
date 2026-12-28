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
const ANA = { id: 'ana', name: 'Ana Tutora', profilePictureUrl: null, rating: 4.8, reviewCount: 5, pricePerHour: 50000 };
const BETO = { id: 'beto', name: 'Beto Tutor', profilePictureUrl: null, rating: 0, reviewCount: 0, overallRating: 0, overallReviewCount: 0, pricePerHour: 40000 };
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
const booked = () => screen.queryAllByRole('button', { name: /^Agendar / }).map((b) => b.getAttribute('aria-label'));
const hour = (label) => screen.getByRole('listitem', { name: label });
const pick = (name) => fireEvent.click(screen.getByRole('radio', { name }));
const day = (iso) => screen.getByRole('button', {
  name: new RegExp(`^${new Date(iso).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' })}`),
});
const openDay = () => screen.getByRole('gridcell', { selected: true }).textContent;
const profileLinks = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));

function renderView() {
  return render(<CourseAvailability courseId={COURSE_ID} courseName="Cálculo" />);
}

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  useAuth.mockReturnValue({ user: { isLoggedIn: true }, loading: false });
  AvailabilityService.getCourseAvailability.mockResolvedValue(AVAILABILITY);
});

it('opens on the first day with hours, each hour with its tutors, their rating and the total price', async () => {
  renderView();

  await screen.findByRole('grid');
  expect(AvailabilityService.getCourseAvailability).toHaveBeenCalledTimes(1);
  expect(openDay()).toBe('4');
  expect(booked()).toEqual([
    `Agendar ${range(DAY1_A, 60)} con Ana Tutora`,
    `Agendar ${range(DAY1_A, 60)} con Beto Tutor`,
    `Agendar ${range(DAY1_B, 60)} con Beto Tutor`,
  ]);
  const first = within(hour(range(DAY1_A, 60))).getAllByRole('listitem');
  expect(first[0]).toHaveTextContent('4,8 (5 reseñas)$50000');
  expect(first[1]).toHaveTextContent('Nuevo en Calico$40000');
  expect(screen.queryByText(/^(Mañana|Tarde|Noche)$/)).toBeNull();
  expect(screen.queryByText('Cálculo')).toBeNull(); // the page already says it
});

it('a tutor with reviews only in other courses shows those, not "Nuevo"', async () => {
  const tutors = [ANA, { ...BETO, overallRating: 4.6, overallReviewCount: 26 }];
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, tutors });
  renderView();

  await screen.findByRole('grid');
  expect(hour(range(DAY1_B, 60))).toHaveTextContent('4,6 en otras materias (26)');
  expect(screen.queryByText('Nuevo en Calico')).toBeNull();
});

it('marks only the days with hours and does not leave the months that have them', async () => {
  renderView();
  await screen.findByRole('grid');

  expect(day(DAY1_A)).not.toHaveAttribute('aria-disabled');
  expect(day(DAY2)).not.toHaveAttribute('aria-disabled');
  expect(day('2030-03-06T12:00:00.000Z')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled();

  fireEvent.click(day(DAY2));
  expect(booked()).toEqual([`Agendar ${range(DAY2, 60)} con Ana Tutora`]);
});

it('offers only the lengths someone gives, and a longer one leaves only its tutors and its price', async () => {
  renderView();
  await screen.findByRole('grid');
  pick('1 h 30');
  expect(booked()).toEqual([`Agendar ${range(DAY1_A, 90)} con Ana Tutora`]);
  expect(hour(range(DAY1_A, 90))).toHaveTextContent('$75000');
  pick('2 h');
  expect(hour(range(DAY1_A, 120))).toHaveTextContent('$100000');
});

it('nobody gives 2 h: that length is not there', async () => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, slots: AVAILABILITY.slots.slice(2) });
  renderView();
  await screen.findByRole('grid');
  expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1 h', '1 h 30', 'Hora', 'Precio', 'Calificación']);
});

it('a length that leaves the chosen day without hours says so and offers the next day, in another month too', async () => {
  const april = '2030-04-02T12:00:00.000Z';
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    ...AVAILABILITY,
    slots: [...AVAILABILITY.slots, { startTimestamp: april, options: [{ tutorId: 'ana', durations: [60, 90, 120] }] }],
  });
  renderView();
  await screen.findByRole('grid');
  fireEvent.click(day(DAY2));
  pick('2 h');

  expect(screen.getByText('No hay sesiones de 2 h este día.')).toBeInTheDocument();
  expect(booked()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /^Ver martes, 2 de abril/ }));

  expect(screen.getByText(/abril de 2030/i, { selector: 'p' })).toBeInTheDocument();
  expect(openDay()).toBe('2');
  expect(booked()).toEqual([`Agendar ${range(april, 120)} con Ana Tutora`]);
});

it('by price the cheapest goes first; a tie goes to the nearest hour', async () => {
  renderView();
  await screen.findByRole('grid');
  pick('Precio');
  expect(booked()).toEqual([
    `Agendar ${range(DAY1_A, 60)} con Beto Tutor`,
    `Agendar ${range(DAY1_A, 60)} con Ana Tutora`,
    `Agendar ${range(DAY1_B, 60)} con Beto Tutor`,
  ]);
});

it('an hour with more than three tutors shows three and opens the rest', async () => {
  const tutors = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...ANA, id, name: `Tutor ${id}` }));
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    success: true, tutors, slots: [{ startTimestamp: DAY1_A, options: tutors.map(({ id }) => ({ tutorId: id, durations: [60] })) }],
  });
  renderView();
  await screen.findByRole('grid');

  expect(booked()).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: /^Ver más \(2\)/ }));
  expect(booked()).toHaveLength(5);
  expect(within(hour(range(DAY1_A, 60))).getAllByRole('link')[3]).toHaveFocus();
});

it('coming back from a profile keeps the day, the length and the order', async () => {
  const { unmount } = renderView();
  await screen.findByRole('grid');
  fireEvent.click(day(DAY2));
  pick('1 h 30');
  pick('Precio');
  unmount();

  renderView();
  await screen.findByRole('grid');
  expect(booked()).toEqual([`Agendar ${range(DAY2, 90)} con Ana Tutora`]);
  expect(screen.getByRole('radio', { name: 'Precio' })).toBeChecked();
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

it("every photo and name goes to the tutor's profile with the course chosen", async () => {
  renderView();
  await screen.findByRole('grid');

  const profile = (id) => `/home/buscar-tutores/tutor/${id}?courseId=${COURSE_ID}`;
  const row = screen.getByRole('region', { name: '¿Prefieres elegir por tutor?' });
  expect(within(row).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([profile('ana'), profile('beto')]);
  expect(new Set(profileLinks())).toEqual(new Set([profile('ana'), profile('beto')]));
});

it('with no hours, says so and offers the "Avísame" alert', async () => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({ success: true, tutors: [], slots: [] });
  renderView();

  expect(await screen.findByText('Por ahora nadie tiene horarios para esta materia')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Avísame' })).toHaveAttribute('data-course-id', COURSE_ID);
  expect(screen.queryByRole('grid')).toBeNull();
});

it('with tutors but no free hours, still links their profiles', async () => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({ ...AVAILABILITY, slots: [] });
  renderView();

  expect(await screen.findByText('Por ahora nadie tiene horarios para esta materia')).toBeInTheDocument();
  expect(profileLinks()).toHaveLength(2);
});

it('after an error, "Reintentar" loads the hours again', async () => {
  AvailabilityService.getCourseAvailability
    .mockResolvedValueOnce({ success: false, tutors: [], slots: [] })
    .mockResolvedValueOnce(AVAILABILITY);
  renderView();

  expect(await screen.findByText('No pudimos cargar los horarios.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  expect(await screen.findByRole('grid')).toBeInTheDocument();
  expect(AvailabilityService.getCourseAvailability).toHaveBeenCalledTimes(2);
});
