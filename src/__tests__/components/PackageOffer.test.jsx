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
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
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
  const choices = () => screen.queryAllByRole('link', { name: /^Elegir el paquete/ });
  beforeEach(() => window.sessionStorage.clear());

  it('from 3 h on applies the package and lists only the tutors who can sell it, with the total', async () => {
    await open(
      [tutor('a'), tutor('no', { acceptsPackages: false }), tutor('sinhoras'), tutor('sinprecio', { pricePerHour: null }), tutor('b', { pricePerHour: 40000 })],
      [slot('a', 'no', 'sinprecio', 'b')],
    );
    const box = within(screen.getByTestId('course-packages'));
    const more = box.getByRole('button', { name: 'Una hora más' });
    expect(box.getByRole('button', { name: 'Una hora menos' })).toBeDisabled();
    fireEvent.click(more); // 2 h
    expect(choices()).toHaveLength(0);
    expect(box.getByText(/Para 1 o 2 horas/)).toBeInTheDocument();

    fireEvent.click(more); // 3 h
    expect(box.getByRole('status')).toHaveTextContent('Paquete de 3 a 5 h aplicado: 10 % menos');
    expect(box.getByText('2 tutores con paquete de horas')).toBeInTheDocument();
    expect(choices().map((a) => a.getAttribute('href'))).toEqual([
      '/home/paquetes/comprar?tutorId=a&courseId=c1&hours=3', '/home/paquetes/comprar?tutorId=b&courseId=c1&hours=3',
    ]);

    fireEvent.click(box.getByRole('button', { name: /12 h o más/ }));
    expect(box.getByText('$480000 por 12 h')).toBeInTheDocument();
    expect(box.getAllByText('$40000 por hora')).toHaveLength(1);
    expect(box.getByText('$32000 por hora')).toBeInTheDocument();
    expect(screen.getByRole('grid')).toBeInTheDocument(); // the calendar stays
  });

  it('remembers the hours when the student comes back from a profile', async () => {
    await open([tutor('a')], [slot('a')]);
    fireEvent.click(screen.getByRole('button', { name: /6 a 11 h/ }));
    expect(JSON.parse(window.sessionStorage.getItem('calico_course_availability_choice'))).toMatchObject({ courseId: 'c1', hours: 6 });
  });

  it('is not there when no tutor of the course sells packages', async () => {
    await open([tutor('a', { acceptsPackages: false })], [slot('a')]);
    expect(screen.queryByTestId('course-packages')).toBeNull();
  });
});
