import { fireEvent, render, screen } from '@testing-library/react';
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
  expect(screen.getByRole('link', { name: 'Cómo funcionan' })).toHaveAttribute('href', '/home/paquetes');
});

it('without a price or a course, only the discounts', () => {
  render(<PackageOffer />);
  expect(rows()).toEqual(['3 a 5 h10 % menos', '6 a 11 h15 % menos', '12 h o más20 % menos']);
  expect(buyLink()).toBeInTheDocument();
});

it.each([[[false, true], 1], [[false, false], 0]])('the course page offers packages only if a tutor accepts them: %j', async (accepts, count) => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    success: true, slots: [], tutors: accepts.map((acceptsPackages, i) => ({ id: `t${i}`, name: `Tutor ${i}`, rating: 0, reviewCount: 0, acceptsPackages })),
  });
  render(<CourseAvailability courseId="c1" courseName="Cálculo" />);
  await screen.findByText('Tutor 0');
  const toggles = screen.queryAllByRole('button', { name: 'Paga hasta 20 % menos con un paquete' });
  expect(toggles).toHaveLength(count);
  toggles.forEach((toggle) => fireEvent.click(toggle));
  expect(screen.queryAllByTestId('package-offer')).toHaveLength(count);
});

it.each([[true, 'Ver paquetes', '/home/paquetes'], [false, 'Elegir materia', '/home/buscar-tutores']])('the first screen shows the discounts and one way forward: %s', (showRules, name, href) => {
  render(<PackageHighlight showRules={showRules} />);
  expect(screen.getByRole('heading')).toHaveTextContent('Paquetes de horas: ahorra hasta 20 %');
  expect(rows()).toEqual(['3 a 5 h: 10 %', '6 a 11 h: 15 %', '12 h o más: 20 %']);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
});
