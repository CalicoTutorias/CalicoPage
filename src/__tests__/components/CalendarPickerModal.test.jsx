/**
 * The calendar window: with only «Guardar y publicar» a tutor ends up with a
 * schedule (feedback of a tutor who saved and got none).
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CalendarPickerModal from '@/app/components/CalendarPickerModal/CalendarPickerModal';
import CalendarService from '@/app/services/integrations/CalendarService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true,
  default: { listCalendars: jest.fn(), saveSyncSettings: jest.fn() },
}));

const onSaved = jest.fn();
const onClose = jest.fn();

async function open(props = {}) {
  render(
    <I18nProvider>
      <CalendarPickerModal currentIds={[]} currentMode="available" weeklyHours={0} onClose={onClose} onSaved={onSaved} {...props} />
    </I18nProvider>,
  );
  await screen.findByLabelText(/Recursos/);
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar y publicar' }));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  CalendarService.listCalendars.mockResolvedValue([
    { id: 'personal', summary: 'Personal', primary: true },
    { id: 'recursos', summary: 'Recursos' },
  ]);
  CalendarService.saveSyncSettings.mockResolvedValue({ success: true });
});

it('the first time, saving without touching anything sends the hours too', async () => {
  await open();
  save();

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({
    calendarIds: ['personal'],
    mode: 'busy',
    workingHours: { days: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '20:00' },
  });
  expect(onSaved).toHaveBeenCalledWith({ ids: ['personal'], names: ['Personal'], mode: 'busy' });
});

it('sends two calendars and the days and hours the tutor picked', async () => {
  await open();
  fireEvent.click(screen.getByLabelText(/Recursos/));
  fireEvent.click(screen.getByRole('button', { name: 'viernes' }));
  fireEvent.click(screen.getByRole('button', { name: 'sábado' }));
  fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '14:00' } });
  save();

  await waitFor(() => expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({
    calendarIds: ['personal', 'recursos'],
    mode: 'busy',
    workingHours: { days: [1, 2, 3, 4, 6], startTime: '14:00', endTime: '20:00' },
  }));
});

it('does not ask for the hours again when the tutor already has them', async () => {
  await open({ currentIds: ['recursos'], currentMode: 'busy', weeklyHours: 12 });
  expect(screen.getByText(/las 12 horas a la semana/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
  save();

  await waitFor(() => expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({ calendarIds: ['recursos'], mode: 'busy' }));
});

it('keeps what a tutor had: events as the schedule, without hours', async () => {
  await open({ currentIds: ['recursos'], currentMode: 'available' });
  expect(screen.getByRole('radio', { name: /Solo agéndenme/ })).toBeChecked();
  expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
});

it.each([
  ['no calendar', () => fireEvent.click(screen.getByLabelText(/Personal/)), 'Marca al menos un calendario.'],
  ['no days', () => ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'].forEach((name) => fireEvent.click(screen.getByRole('button', { name }))), 'Elige al menos un día.'],
  ['an end before the start', () => fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '07:00' } }), /al menos una hora después/],
])('with %s it says so and does not save', async (_case, change, message) => {
  await open();
  change();
  save();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(CalendarService.saveSyncSettings).not.toHaveBeenCalled();
});

it('stays open with an error when the server refuses', async () => {
  CalendarService.saveSyncSettings.mockResolvedValue({ success: false });
  await open();
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('Error al guardar');
  expect(onClose).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});
