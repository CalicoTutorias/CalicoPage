/** Buying a package: what it costs on screen and what happens after Wompi answers. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import BuyPackagePage from '@/app/home/paquetes/comprar/page';
import { PackageService } from '@/app/services/core/PackageService';
import { PaymentService } from '@/app/services/core/PaymentService';
import { openWompiCheckout } from '@/app/services/utils/wompiCheckout';

const mockPush = jest.fn();
const mockUser = { current: { isLoggedIn: true } };
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  const i18n = {
    locale: 'es', formatCurrency: (n) => `$${n}`, formatDate: () => 'DÍA',
    t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
  };
  return { useI18n: () => i18n };
});
jest.mock('next/navigation', () => {
  const params = new URLSearchParams('tutorId=t1&courseId=c1');
  return { useRouter: () => ({ push: mockPush }), useSearchParams: () => params };
});
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser.current, loading: false }) }));
jest.mock('@/app/services/core/PackageService', () => ({ PackageService: { startPurchase: jest.fn() } }));
jest.mock('@/app/services/core/PaymentService', () => ({ PaymentService: { confirmWompiPayment: jest.fn() }, PENDING_CONFIRM_POLLING: { attempts: 1 } }));
jest.mock('@/app/services/utils/wompiCheckout', () => ({
  loadWompiScript: jest.fn(), waitForWompi: jest.fn(async () => true), createWompiWidget: jest.fn(() => ({})), openWompiCheckout: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXT_PUBLIC_PREPAID_PACKAGES = 'true';
  mockUser.current = { isLoggedIn: true };
  jest.spyOn(console, 'error').mockImplementation(() => {});
  global.fetch = jest.fn(async () => ({ json: async () => ({
    tutor: { name: 'Ana', acceptsPackages: true, subjects: [{ courseId: 'c1', courseName: 'Cálculo', price: 45000 }, { courseId: 'c2', courseName: 'Física', price: 50000 }] },
  }) }));
  PackageService.startPurchase.mockResolvedValue({ success: true, checkout: { reference: 'PKG-1', purchase: { amount: 229500 } } });
});
afterEach(() => { delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES; console.error.mockRestore(); });

/** 6 h at 45,000 with 15 % off, up to Wompi's answer. */
async function pay(transaction) {
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('button', { name: /6 a 11 h/ }));
  expect(screen.getByTestId('package-total')).toHaveTextContent('$229500');
  const button = screen.getByRole('button', { name: 'Pagar $229500 con Wompi' });
  expect(button).toBeDisabled(); // the terms first
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await waitFor(() => expect(openWompiCheckout).toHaveBeenCalled());
  expect(PackageService.startPurchase).toHaveBeenCalledWith({ tutorId: 't1', courseId: 'c1', hours: 6 });
  await act(async () => { openWompiCheckout.mock.calls[0][1](transaction && { transaction }); });
}
const payButton = () => screen.queryByRole('button', { name: /Pagar/ });

it('approved: shows the hours and where to book them', async () => {
  PaymentService.confirmWompiPayment.mockResolvedValue({ package: { hours: 6, expiresAt: '2027-07-01T05:00:00Z', tutor: { id: 't1', name: 'Ana' }, course: { id: 'c1', name: 'Cálculo' } } });
  await pay({ id: 'w1', status: 'APPROVED' });
  expect(await screen.findByText('¡Listo! Ya tienes 6 h de Cálculo')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Agendar la primera tutoría' })).toHaveAttribute('href', '/home/buscar-tutores/tutor/t1?courseId=c1');
});

it.each([['APPROVED', /Recibimos tu pago/], ['PENDING', /en proceso con tu banco/]])('%s without confirmation: never offers to pay again', async (status, text) => {
  PaymentService.confirmWompiPayment.mockRejectedValue(new Error('down'));
  await pay({ id: 'w1', status });
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getByText(/PKG-1/)).toBeInTheDocument();
  expect(payButton()).not.toBeInTheDocument();
});

it.each([[null, /No se te cobró nada/], [{ id: 'w1', status: 'DECLINED' }, /rechazado/]])('not paid (%j): says why and lets them try again', async (transaction, text) => {
  await pay(transaction);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(payButton()).toBeEnabled();
});

it('stops when the server charges another price than the one on screen', async () => {
  PackageService.startPurchase.mockResolvedValue({ success: true, checkout: { reference: 'PKG-1', purchase: { amount: 240000 } } });
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(payButton());
  expect(await screen.findByText(/El precio de la materia cambió/)).toBeInTheDocument();
  expect(openWompiCheckout).not.toHaveBeenCalled();
});

it('without a session it asks to log in and comes back here', async () => {
  mockUser.current = null;
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Iniciar sesión para comprar' }));
  expect(decodeURIComponent(mockPush.mock.calls[0][0])).toContain('/home/paquetes/comprar?tutorId=t1&courseId=c1');
});

it('while purchases are closed it sends them to WhatsApp', async () => {
  delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES;
  render(<BuyPackagePage />);
  expect(await screen.findByRole('link', { name: /WhatsApp/ })).toBeInTheDocument();
  expect(payButton()).not.toBeInTheDocument();
});
