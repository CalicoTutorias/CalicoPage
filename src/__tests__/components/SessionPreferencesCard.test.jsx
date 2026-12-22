import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SessionPreferencesCard from '@/app/components/SessionPreferencesCard/SessionPreferencesCard';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';

// Real Spanish strings, with {var} interpolation.
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  const t = (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`);
  return { useI18n: () => ({ t }) };
});
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getMySchedule: jest.fn(), updateMySchedule: jest.fn() },
}));

const button = (name) => screen.getByRole('button', { name });

it('says who puts each discount, and agrees by default', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  render(<SessionPreferencesCard />);

  expect(await screen.findByText('3 a 5 h: 10 % de descuento, lo pones tú.')).toBeInTheDocument();
  expect(screen.getByText('6 a 11 h: 15 % de descuento, lo pones tú.')).toBeInTheDocument();
  expect(screen.getByText('12 h o más: 20 % de descuento, 15 % lo pones tú y 5 % Calico.')).toBeInTheDocument();
  expect(button('De acuerdo')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Guardar')).toBeDisabled();
});

it('saves that the tutor does not agree, next to the other preferences', async () => {
  AvailabilityService.getMySchedule.mockResolvedValue({
    success: true, schedule: { maxSessionMinutes: 90, maxHoursPerDay: 3, maxGroupSize: 2, acceptsPackages: true },
  });
  AvailabilityService.updateMySchedule.mockResolvedValue({ success: true });
  render(<SessionPreferencesCard />);

  fireEvent.click(await screen.findByRole('button', { name: 'No estoy de acuerdo' }));
  fireEvent.click(button('Guardar'));

  expect(await screen.findByText('Preferencias guardadas.')).toBeInTheDocument();
  expect(AvailabilityService.updateMySchedule).toHaveBeenCalledWith({
    maxSessionMinutes: 90, maxHoursPerDay: 3, maxGroupSize: 2, acceptsPackages: false,
  });
  await waitFor(() => expect(button('Guardar')).toBeDisabled());
});
