/** Buying a package: what it costs on screen and what happens after Wompi answers. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import BuyPackagePage from '@/app/home/paquetes/comprar/page';
import { PackageService } from '@/app/services/core/PackageService';
import { PaymentService } from '@/app/services/core/PaymentService';
import { createWompiWidget, openWompiCheckout } from '@/app/services/utils/wompiCheckout';

const mockPush = jest.fn();
const LINK = new URLSearchParams('tutorId=t1&courseId=c1');
const mockParams = { current: LINK };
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
  return { useRouter: () => ({ push: mockPush }), useSearchParams: () => mockParams.current };
});
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser.current, loading: false }) }));
jest.mock('@/app/services/core/PackageService', () => ({ PackageService: { startPurchase: jest.fn() } }));
jest.mock('@/app/services/core/PaymentService', () => ({ PaymentService: { confirmWompiPayment: jest.fn() }, PENDING_CONFIRM_POLLING: { attempts: 1 } }));
jest.mock('@/app/services/utils/wompiCheckout', () => ({
  loadWompiScript: jest.fn(), waitForWompi: jest.fn(async () => true), createWompiWidget: jest.fn(() => ({})), openWompiCheckout: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockUser.current = { isLoggedIn: true };
  mockParams.current = LINK;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  global.fetch = jest.fn(async () => ({ json: async () => ({
    tutor: { name: 'Ana', acceptsPackages: true, subjects: [{ courseId: 'c1', courseName: 'Cálculo', price: 45000 }, { courseId: 'c2', courseName: 'Física', price: 50000 }] },
  }) }));
  PackageService.startPurchase.mockResolvedValue({ success: true, checkout: { reference: 'PKG-1', purchase: { amount: 229500 } } });
});
afterEach(() => console.error.mockRestore());

/** 6 h at 45,000 with 15 % off, up to Wompi's answer. */
async function pay(transaction) {
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('button', { name: /6 a 11 h/ }));
  expect(screen.getByTestId('package-total')).toHaveTextContent('$229500');
  const button = screen.getByRole('button', { name: 'Pagar $229500 con Wompi' });
  fireEvent.click(button); // the terms first
  expect(screen.getByRole('alert')).toHaveTextContent('Marca esta casilla');
  expect(PackageService.startPurchase).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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

it('with the first session chosen in the calendar: shows it, and after paying goes to confirm it', async () => {
  mockParams.current = new URLSearchParams('tutorId=t1&courseId=c1&start=2030-03-04T13:00:00.000Z&end=2030-03-04T14:00:00.000Z');
  PaymentService.confirmWompiPayment.mockResolvedValue({ package: { hours: 6, expiresAt: '2030-07-01T05:00:00Z', tutor: { id: 't1', name: 'Ana' }, course: { id: 'c1', name: 'Cálculo' } } });
  await pay({ id: 'w1', status: 'APPROVED' });
  const link = await screen.findByRole('link', { name: 'Confirmar la primera tutoría' });
  const url = new URL(link.getAttribute('href'), 'http://localhost');
  expect(url.pathname).toBe('/home/agendar');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ tutorId: 't1', courseId: 'c1', start: '2030-03-04T13:00:00.000Z', end: '2030-03-04T14:00:00.000Z' });
  expect(createWompiWidget.mock.calls[0][0].returnTo).toBe(link.getAttribute('href')); // also from the bank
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

it('says next to each field what is missing, and goes to the first one', async () => {
  mockParams.current = new URLSearchParams('tutorId=t1');
  render(<BuyPackagePage />);
  const select = await screen.findByRole('combobox', { name: 'Materia' });
  fireEvent.click(screen.getByRole('button', { name: 'Comprar un paquete' }));
  expect(screen.getByText('Elige la materia para continuar.')).toBeInTheDocument();
  expect(screen.getByText('Marca esta casilla para poder pagar.')).toBeInTheDocument();
  expect(select).toHaveFocus();
  expect(select).toBeInvalid();

  fireEvent.change(select, { target: { value: 't1:c2' } });
  expect(screen.queryByText('Elige la materia para continuar.')).not.toBeInTheDocument();
  fireEvent.click(payButton());
  expect(screen.getByRole('checkbox')).toHaveFocus();
  expect(PackageService.startPurchase).not.toHaveBeenCalled();
});

it('without a session it asks to choose first, but not for the terms', async () => {
  mockUser.current = null;
  mockParams.current = new URLSearchParams('tutorId=t1');
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Iniciar sesión para comprar' }));
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(mockPush).not.toHaveBeenCalled();
});

it('stops when the server charges another price than the one on screen', async () => {
  PackageService.startPurchase.mockResolvedValue({ success: true, checkout: { reference: 'PKG-1', purchase: { amount: 240000 } } });
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(payButton());
  expect(await screen.findByText(/El precio cambió/)).toBeInTheDocument();
  expect(openWompiCheckout).not.toHaveBeenCalled();
});

it('without a session it asks to log in and comes back here', async () => {
  mockUser.current = null;
  render(<BuyPackagePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Iniciar sesión para comprar' }));
  expect(decodeURIComponent(mockPush.mock.calls[0][0])).toContain('/home/paquetes/comprar?tutorId=t1&courseId=c1&hours=3');
});

it.each([['8', '8 h'], ['2', '3 h'], ['abc', '3 h']])('opens with the hours of the link when they are valid: %s', async (hours, shown) => {
  mockParams.current = new URLSearchParams(`tutorId=t1&courseId=c1&hours=${hours}`);
  render(<BuyPackagePage />);
  expect(await screen.findByText(shown)).toBeInTheDocument();
});
