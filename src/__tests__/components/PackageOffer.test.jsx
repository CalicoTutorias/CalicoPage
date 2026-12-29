import { fireEvent, render, screen, within } from '@testing-library/react';
import CourseAvailability from '@/app/components/CourseAvailability/CourseAvailability';
import PackageHighlight from '@/app/components/PackageOffer/PackageHighlight';
import PackageOffer from '@/app/components/PackageOffer/PackageOffer';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';

jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      locale: 'es',
      formatDate: () => 'DÍA',
      formatCurrency: (n) => `$${n}`,
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
    }),
  };
});
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
jest.mock('@/app/services/core/AvailabilityService', () => ({ AvailabilityService: { getCourseAvailability: jest.fn() } }));
jest.mock('@/app/components/AuthModal/AuthModal', () => ({ __esModule: true, default: () => null }));

const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent);
const buyLink = () => screen.getByRole('link', { name: 'Comprar un paquete' });

it('shows what an hour costs at each tier and opens the purchase page', () => {
  render(<PackageOffer pricePerHour={45000} courseId="c1" tutorId="t1" />);
  expect(rows()).toEqual([
    '3 a 5 h$40500 por hora10 % menos', '6 a 11 h$38250 por hora15 % menos', '12 h o más$36000 por hora20 % menos',
  ]);
  expect(buyLink()).toHaveAttribute('href', '/home/paquetes/comprar?tutorId=t1&courseId=c1');
});

it('without a price or a course, only the discounts', () => {
  render(<PackageOffer />);
  expect(rows()).toEqual(['3 a 5 h10 % menos', '6 a 11 h15 % menos', '12 h o más20 % menos']);
  expect(buyLink()).toBeInTheDocument();
});

it('the first screen shows the discounts, sends to choose a course and explains the rules in a window', () => {
  render(<PackageHighlight />);
  expect(screen.getByRole('heading')).toHaveTextContent('Paquetes de horas: ahorra hasta 20 %');
  expect(rows()).toEqual(['3 a 5 h: 10 %', '6 a 11 h: 15 %', '12 h o más: 20 %']);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Elegir materia' })).toHaveAttribute('href', '/home/buscar-tutores');

  const how = screen.getByRole('button', { name: 'Cómo funcionan' });
  how.focus();
  fireEvent.click(how);
  const window_ = within(screen.getByRole('dialog', { name: 'Cómo funcionan los paquetes de horas' }));
  expect(window_.getByText(/Las que no uses se vencen/)).toBeInTheDocument();
  expect(window_.getByText(/100 % en los primeros 5 días hábiles/)).toBeInTheDocument();
  expect(window_.getByRole('link', { name: 'Escribirnos por WhatsApp' })).toHaveAttribute('href', expect.stringContaining('https://wa.me/'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(how).toHaveFocus();
});

describe('the hours of a course', () => {
  const tutor = (id, extra) => ({ id, name: `Tutor ${id}`, rating: 0, reviewCount: 0, pricePerHour: 50000, acceptsPackages: true, ...extra });
  const slot = (...ids) => ({ startTimestamp: '2030-03-04T12:00:00.000Z', options: ids.map((tutorId) => ({ tutorId, durations: [60] })) });
  const open = async (tutors, slots) => {
    AvailabilityService.getCourseAvailability.mockResolvedValue({ success: true, tutors, slots });
    render(<CourseAvailability courseId="c1" courseName="Cálculo" />);
    await screen.findByRole('grid');
  };
  const pick = (name) => fireEvent.click(screen.getByRole('radio', { name }));
  const bookable = () => screen.getAllByRole('button', { name: /^Agendar / });
  beforeEach(() => { window.sessionStorage.clear(); mockPush.mockClear(); });

  it('from 3 h on, "Duración" applies the package to everything: tutors, calendar and prices', async () => {
    await open(
      [tutor('a'), tutor('no', { acceptsPackages: false }), tutor('sinprecio', { pricePerHour: null }), tutor('b', { pricePerHour: 40000 })],
      [slot('no'), { ...slot('a', 'no', 'sinprecio', 'b'), startTimestamp: '2030-03-05T12:00:00.000Z' }],
    );
    expect(screen.queryByRole('button', { name: 'Una hora más' })).toBeNull();
    expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('4');

    pick('3 h o más');
    expect(screen.getByRole('status')).toHaveTextContent('Paquete aplicado: 10 % menos');
    expect(screen.getByRole('button', { name: 'Una hora menos' })).toBeDisabled();
    expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('5'); // nobody sells them on the 4th
    expect(bookable()).toHaveLength(2);
    expect(screen.queryByText('Tutor no')).toBeNull();
    expect(screen.getByText('$135000 por 3 h')).toBeInTheDocument();
    expect(screen.getByText('$45000/h')).toBeInTheDocument(); // the list of tutors, too

    for (let n = 3; n < 6; n += 1) fireEvent.click(screen.getByRole('button', { name: 'Una hora más' }));
    expect(screen.getByText('$255000 por 6 h')).toBeInTheDocument();
    fireEvent.click(bookable()[0]);
    const url = new URL(mockPush.mock.calls[0][0], 'http://localhost');
    expect(url.pathname).toBe('/home/paquetes/comprar');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tutorId: 'a', courseId: 'c1', hours: '6', start: '2030-03-05T12:00:00.000Z', end: '2030-03-05T13:00:00.000Z',
    });

    pick('1 h');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getAllByText('Tutor no').length).toBeGreaterThan(0);
  });

  it('keeps the hours when the student comes back from a profile', async () => {
    window.sessionStorage.setItem('calico_course_availability_choice', JSON.stringify({ courseId: 'c1', hours: 6 }));
    await open([tutor('a')], [slot('a')]);
    expect(screen.getByRole('radio', { name: '3 h o más' })).toBeChecked();
    expect(screen.getByText('$255000 por 6 h')).toBeInTheDocument();
  });

  it('no tutor of the course sells packages: that option is not there, whatever was chosen before', async () => {
    window.sessionStorage.setItem('calico_course_availability_choice', JSON.stringify({ courseId: 'c1', hours: 6 }));
    await open([tutor('a', { acceptsPackages: false })], [slot('a')]);
    expect(screen.queryByRole('radio', { name: '3 h o más' })).toBeNull();
    expect(bookable()).toHaveLength(1);
  });
});
