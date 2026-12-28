/**
 * "Configurar" in Disponibilidad: Google Calendar and how students may book, in
 * one panel with one button. With only "Guardar y publicar" a tutor who just
 * connected ends up with a schedule (feedback of a tutor who saved and got none).
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SettingsPanel from '@/app/components/UnifiedAvailability/SettingsPanel';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import CalendarService from '@/app/services/integrations/CalendarService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/components/GoogleCalendarButton/GoogleCalendarButton', () => () => null);
jest.mock('@/app/services/core/AvailabilityService', () => ({ AvailabilityService: { updateMySchedule: jest.fn() } }));
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true,
  default: { listCalendars: jest.fn(), saveSyncSettings: jest.fn() },
}));

const onSaved = jest.fn();
const onClose = jest.fn();
const CHOSEN = { calendarSyncIds: ['recursos'], calendarSyncMode: 'busy', maxSessionMinutes: 90, maxHoursPerDay: 3, maxGroupSize: 2, acceptsPackages: true };

async function open(props = {}) {
  render(
    <I18nProvider>
      <SettingsPanel schedule={null} connected weeklyHours={0} onClose={onClose} onSaved={onSaved} {...props} />
    </I18nProvider>,
  );
  if (props.connected !== false) await screen.findByLabelText(/Recursos/);
}
const button = (name) => screen.getByRole('button', { name });
const radio = (name) => screen.getByRole('radio', { name });

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  CalendarService.listCalendars.mockResolvedValue([
    { id: 'personal', summary: 'Personal', primary: true },
    { id: 'recursos', summary: 'Recursos' },
  ]);
  CalendarService.saveSyncSettings.mockResolvedValue({ success: true });
  AvailabilityService.updateMySchedule.mockResolvedValue({ success: true });
});

describe('Google Calendar', () => {
  const save = () => fireEvent.click(button('Guardar y publicar'));

  it('opened to publish, saving without touching anything sends the hours too', async () => {
    await open({ publish: true });
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({
      calendarIds: ['personal'],
      mode: 'busy',
      workingHours: { days: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '20:00' },
    });
    expect(onSaved).toHaveBeenCalledWith({ calendar: { ids: ['personal'], names: ['Personal'], mode: 'busy' } });
    expect(AvailabilityService.updateMySchedule).not.toHaveBeenCalled();
  });

  it('opened from the button, a calendar never chosen is not published by saving something else', async () => {
    await open();
    expect(button('Guardar')).toBeDisabled();
    fireEvent.click(radio('Solo 1 h'));
    fireEvent.click(button('Guardar'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(CalendarService.saveSyncSettings).not.toHaveBeenCalled();
  });

  it('sends two calendars and the days and hours the tutor picked', async () => {
    await open();
    fireEvent.click(screen.getByLabelText(/Recursos/));
    fireEvent.click(button('viernes'));
    fireEvent.click(button('sábado'));
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '14:00' } });
    save();
    await waitFor(() => expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({
      calendarIds: ['personal', 'recursos'],
      mode: 'busy',
      workingHours: { days: [1, 2, 3, 4, 6], startTime: '14:00', endTime: '20:00' },
    }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('does not ask for the hours again when the tutor already has them, and changes the mode', async () => {
    await open({ schedule: CHOSEN, weeklyHours: 12 });
    expect(screen.getByText(/las 12 horas a la semana/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
    fireEvent.click(radio(/Solo agéndenme/));
    save();
    await waitFor(() => expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({ calendarIds: ['recursos'], mode: 'available' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it.each([
    ['no calendar', () => fireEvent.click(screen.getByLabelText(/Personal/)), 'Marca al menos un calendario.'],
    ['no days', () => ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'].forEach((name) => fireEvent.click(button(name))), 'Elige al menos un día.'],
    ['an end before the start', () => fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '07:00' } }), /al menos una hora después/],
  ])('with %s it says so and does not save', async (_case, change, message) => {
    await open({ publish: true });
    change();
    save();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(CalendarService.saveSyncSettings).not.toHaveBeenCalled();
  });

  it('stays open with an error when the server refuses', async () => {
    CalendarService.saveSyncSettings.mockResolvedValue({ success: false });
    await open({ publish: true });
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent('Error al guardar');
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('how students may book', () => {
  it('says who puts each discount, and agrees by default', async () => {
    await open({ connected: false });
    expect(screen.getByText('3 a 5 h: 10 % de descuento, lo pones tú.')).toBeInTheDocument();
    expect(screen.getByText('6 a 11 h: 15 % de descuento, lo pones tú.')).toBeInTheDocument();
    expect(screen.getByText('12 h o más: 20 % de descuento, 15 % lo pones tú y 5 % Calico.')).toBeInTheDocument();
    expect(radio('De acuerdo')).toBeChecked();
    expect(button('Guardar')).toBeDisabled();
  });

  it('saves only what changed', async () => {
    await open({ connected: false, schedule: CHOSEN });
    fireEvent.click(radio('No estoy de acuerdo'));
    fireEvent.change(screen.getByLabelText('Máximo de horas de tutoría por día'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Tutorías grupales'), { target: { value: '1' } });
    fireEvent.click(button('Guardar'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(AvailabilityService.updateMySchedule).toHaveBeenCalledWith({ acceptsPackages: false, maxHoursPerDay: 6, maxGroupSize: 1 });
    expect(onSaved).toHaveBeenCalledWith({ preferences: { maxSessionMinutes: 90, maxHoursPerDay: 6, maxGroupSize: 1, acceptsPackages: false } });
  });

  it('keeps the colours of the free hours in this browser', async () => {
    await open({ connected: false });
    fireEvent.click(button('Azul'));
    fireEvent.click(button('Guardar'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(localStorage.getItem('calico_block_recurring_color')).toBe('#bfdbfe');
  });
});

describe('closing', () => {
  it('without changes it just closes', async () => {
    await open({ connected: false });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('with changes it asks: go on editing keeps them, discard closes without saving', async () => {
    await open({ connected: false });
    fireEvent.click(radio('Solo 1 h'));
    fireEvent.click(button('Cerrar'));
    expect(screen.getByRole('alert')).toHaveTextContent('Tienes cambios sin guardar.');
    fireEvent.click(button('Seguir editando'));
    expect(radio('Solo 1 h')).toBeChecked();

    fireEvent.click(button('Cancelar'));
    fireEvent.click(button('Descartar cambios'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(AvailabilityService.updateMySchedule).not.toHaveBeenCalled();
  });
});
