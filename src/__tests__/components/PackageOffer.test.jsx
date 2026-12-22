import { render, screen } from '@testing-library/react';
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
const whatsappText = () => new URL(screen.getByRole('link', { name: /WhatsApp/ }).href).searchParams.get('text');

it('shows what an hour costs at each tier and asks for it on WhatsApp', () => {
  render(<PackageOffer pricePerHour={45000} courseName="Cálculo" tutorName="Ana" />);
  expect(rows()).toEqual([
    '3 a 5 h$40500 por hora10 % menos', '6 a 11 h$38250 por hora15 % menos', '12 h o más$36000 por hora20 % menos',
  ]);
  expect(whatsappText()).toBe('Hola, Calico. Quiero un paquete de horas de Cálculo con Ana.');
});

it('opens the purchase page once packages can be bought', () => {
  process.env.NEXT_PUBLIC_PREPAID_PACKAGES = 'true';
  try {
    render(<PackageOffer pricePerHour={45000} courseId="c1" tutorId="t1" />);
    expect(screen.getByRole('link', { name: 'Comprar un paquete' })).toHaveAttribute('href', '/home/paquetes/comprar?tutorId=t1&courseId=c1');
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).not.toBeInTheDocument();
  } finally {
    delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES;
  }
});

it('without a price or a course, only the discounts', () => {
  render(<PackageOffer />);
  expect(rows()).toEqual(['3 a 5 h10 % menos', '6 a 11 h15 % menos', '12 h o más20 % menos']);
  expect(whatsappText()).toBe('Hola, Calico. Quiero un paquete de horas.');
});

it.each([[[false, true], 1], [[false, false], 0]])('the course page offers packages only if a tutor accepts them: %j', async (accepts, count) => {
  AvailabilityService.getCourseAvailability.mockResolvedValue({
    success: true, slots: [], tutors: accepts.map((acceptsPackages, i) => ({ id: `t${i}`, name: `Tutor ${i}`, rating: 0, reviewCount: 0, acceptsPackages })),
  });
  render(<CourseAvailability courseId="c1" courseName="Cálculo" pricePerHour={45000} />);
  await screen.findByText('Tutor 0');
  expect(screen.queryAllByTestId('package-offer')).toHaveLength(count);
});

it.each([[false, ['Elegir materia']], [true, ['Elegir materia', 'Cómo funcionan']]])('the first screen explains the prepaid rules only once packages can be bought: %s', (open, links) => {
  if (open) process.env.NEXT_PUBLIC_PREPAID_PACKAGES = 'true';
  try {
    render(<PackageHighlight />);
    expect(screen.getByRole('heading')).toHaveTextContent('Paga hasta 20 % menos por hora');
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(links);
  } finally {
    delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES;
  }
});
