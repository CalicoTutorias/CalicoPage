/** The window for a new block: several days at once, with the hours from the grid. */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AddAvailabilityModal from '@/app/components/AddAvailabilityModal/AddAvailabilityModal';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { createAvailability: jest.fn(), updateAvailability: jest.fn(), deleteAvailability: jest.fn() },
}));

const onClose = jest.fn();
const onChanged = jest.fn();
const MONDAY = { dayOfWeek: 1, date: '2099-01-05', startTime: '08:00', endTime: '10:00' };

function open(initial = MONDAY) {
  render(
    <I18nProvider>
      <AddAvailabilityModal initial={initial} onClose={onClose} onChanged={onChanged} />
    </I18nProvider>,
  );
}
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  jest.clearAllMocks();
  AvailabilityService.createAvailability.mockResolvedValue({ success: true, skippedDays: [] });
});

it('starts with the day and hours of the grid and saves the days marked in one request', async () => {
  open();
  expect(screen.getByRole('button', { name: 'lunes' })).toHaveAttribute('aria-pressed', 'true');
  click('martes');
  click('miércoles');
  click('Guardar');

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(AvailabilityService.createAvailability).toHaveBeenCalledTimes(1);
  expect(AvailabilityService.createAvailability).toHaveBeenCalledWith({
    recurring: true, daysOfWeek: [1, 2, 3], startTime: '08:00', endTime: '10:00', label: undefined,
  });
});

it('stays to say which days were skipped, with the others already saved', async () => {
  AvailabilityService.createAvailability.mockResolvedValue({ success: true, skippedDays: [2, 3] });
  open();
  click('martes');
  click('miércoles');
  click('Guardar');

  expect(await screen.findByRole('dialog', { name: 'Guardamos los demás días' })).toHaveTextContent('Ya tenías un bloque a esas horas en: martes y miércoles.');
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  click('Entendido');
  expect(onClose).toHaveBeenCalled();
});

it('a one-time block goes with its date and its name', async () => {
  open();
  fireEvent.click(screen.getByRole('radio', { name: 'Solo un día' }));
  fireEvent.change(screen.getByLabelText('Nombre (opcional)'), { target: { value: ' Parciales ' } });
  click('Guardar');

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(AvailabilityService.createAvailability).toHaveBeenCalledWith({
    recurring: false, specificDate: '2099-01-05', startTime: '08:00', endTime: '10:00', label: 'Parciales',
  });
});

it.each([
  ['no day', () => click('lunes'), 'Marca al menos un día'],
  ['under one hour', () => fireEvent.change(screen.getByLabelText('Hora fin'), { target: { value: '08:30' } }), 'El bloque debe durar al menos 1 hora'],
  ['end before start', () => fireEvent.change(screen.getByLabelText('Hora fin'), { target: { value: '07:00' } }), 'La hora de fin debe ser posterior a la hora de inicio'],
])('does not send a block with %s', (_name, edit, message) => {
  open();
  edit();
  click('Guardar');
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(AvailabilityService.createAvailability).not.toHaveBeenCalled();
});

it('stays open with the reason when every day already has a block at those hours', async () => {
  AvailabilityService.createAvailability.mockResolvedValue({ success: false, code: 'OVERLAP' });
  open();
  click('Guardar');
  expect(await screen.findByRole('alert')).toHaveTextContent('Ese horario se cruza con otro bloque.');
  expect(onChanged).not.toHaveBeenCalled();
});

it('Escape closes it', () => {
  open();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});

describe('a block already there', () => {
  const BLOCK = { id: 'b1', dayOfWeek: 1, startTime: '08:00:00', endTime: '12:00:00', recurring: true, specificDate: null, label: 'Mañanas' };
  const openBlock = () => render(
    <I18nProvider><AddAvailabilityModal block={BLOCK} onClose={onClose} onChanged={onChanged} /></I18nProvider>,
  );

  it('changes the day and the hours', async () => {
    AvailabilityService.updateAvailability.mockResolvedValue({ success: true });
    openBlock();
    expect(screen.getByLabelText('Hora inicio')).toHaveValue('08:00');
    fireEvent.change(screen.getByLabelText('Día de la semana'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Hora fin'), { target: { value: '11:00' } });
    click('Guardar');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(AvailabilityService.updateAvailability).toHaveBeenCalledWith('b1', {
      recurring: true, dayOfWeek: 3, specificDate: null, startTime: '08:00', endTime: '11:00', label: 'Mañanas',
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('removes it, and stays open with the error when that fails', async () => {
    AvailabilityService.deleteAvailability.mockResolvedValueOnce({ success: false, error: 'No se pudo' });
    openBlock();
    click('Quitar horario');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo');
    expect(onClose).not.toHaveBeenCalled();

    AvailabilityService.deleteAvailability.mockResolvedValueOnce({ success: true });
    click('Quitar horario');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(AvailabilityService.deleteAvailability).toHaveBeenLastCalledWith('b1');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});
