/**
 * "Configuración": Google Calendar and how students may book, in one page with
 * one button. With only "Guardar y publicar" a tutor who just
 * connected ends up with a schedule (feedback of a tutor who saved and got none).
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AvailabilitySettings from '@/app/components/UnifiedAvailability/AvailabilitySettings';
import SettingsForm from '@/app/components/UnifiedAvailability/SettingsForm';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import CalendarService from '@/app/services/integrations/CalendarService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/context/SecureAuthContext', () => {
  const user = { uid: 'tutor-1' };
  return { useAuth: () => ({ user }) };
});
jest.mock('@/app/components/GoogleCalendarButton/GoogleCalendarButton', () => () => null);
jest.mock('@/app/services/core/AvailabilityService', () => ({ AvailabilityService: { updateMySchedule: jest.fn(), getAvailabilityWithFallback: jest.fn() } }));
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true,
  default: { listCalendars: jest.fn(), saveSyncSettings: jest.fn(), getSchedule: jest.fn() },
}));

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: (...args) => push(...args) }) }));

const onCalendarSaved = jest.fn();
const CHOSEN = { calendarSyncIds: ['recursos'], calendarSyncMode: 'busy', maxSessionMinutes: 90, maxHoursPerDay: 3, maxGroupSize: 2, acceptsPackages: true };

async function open(props = {}) {
  render(
    <I18nProvider>
      <SettingsForm schedule={null} connected weeklyHours={0} onCalendarSaved={onCalendarSaved} {...props} />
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
    await waitFor(() => expect(onCalendarSaved).toHaveBeenCalled());
    expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({
      calendarIds: ['personal'],
      mode: 'busy',
      workingHours: { days: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '20:00' },
    });
    expect(AvailabilityService.updateMySchedule).not.toHaveBeenCalled();
  });

  it('opened from the button, a calendar never chosen is not published by saving something else', async () => {
    await open();
    expect(button('Guardar')).toBeDisabled();
    fireEvent.click(radio('Solo 1 h'));
    fireEvent.click(button('Guardar'));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(onCalendarSaved).not.toHaveBeenCalled();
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
    await waitFor(() => expect(onCalendarSaved).toHaveBeenCalled());
  });

  it('does not ask for the hours again when the tutor already has them, and changes the mode', async () => {
    await open({ schedule: CHOSEN, weeklyHours: 12 });
    expect(screen.getByText(/las 12 horas a la semana/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
    fireEvent.click(radio(/Solo agéndenme/));
    save();
    await waitFor(() => expect(CalendarService.saveSyncSettings).toHaveBeenCalledWith({ calendarIds: ['recursos'], mode: 'available' }));
    await waitFor(() => expect(onCalendarSaved).toHaveBeenCalled());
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
    expect(onCalendarSaved).not.toHaveBeenCalled();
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
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(AvailabilityService.updateMySchedule).toHaveBeenCalledWith({ acceptsPackages: false, maxHoursPerDay: 6, maxGroupSize: 1 });
    expect(button('Guardar')).toBeDisabled(); // nothing left to save
  });

  it('keeps the colours of the free hours in this browser', async () => {
    await open({ connected: false });
    fireEvent.click(button('Azul'));
    fireEvent.click(button('Guardar'));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(localStorage.getItem('calico_block_recurring_color')).toBe('#bfdbfe');
  });
});

describe('leaving with changes unsaved', () => {
  const link = () => {
    const a = document.createElement('a');
    a.href = '/tutor/disponibilidad';
    document.body.append(a);
    return a;
  };
  afterEach(() => document.querySelectorAll('body > a').forEach((a) => a.remove()));

  it('without changes a link just works', async () => {
    await open({ connected: false });
    link().addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(document.querySelector('body > a'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('with changes it asks: go on editing keeps them, leaving does not save', async () => {
    await open({ connected: false });
    fireEvent.click(radio('Solo 1 h'));
    fireEvent.click(link());
    expect(screen.getByRole('dialog', { name: 'Tienes cambios sin guardar.' })).toBeInTheDocument();
    fireEvent.click(button('Seguir editando'));
    expect(push).not.toHaveBeenCalled();
    expect(radio('Solo 1 h')).toBeChecked();

    fireEvent.click(document.querySelector('body > a'));
    fireEvent.click(button('Salir sin guardar'));
    expect(push).toHaveBeenCalledWith('/tutor/disponibilidad');
    expect(AvailabilityService.updateMySchedule).not.toHaveBeenCalled();
  });

  it('discarding puts back what was saved', async () => {
    await open({ connected: false });
    fireEvent.click(radio('Solo 1 h'));
    fireEvent.click(button('Descartar cambios'));
    expect(radio('Hasta 2 h')).toBeChecked();
    expect(button('Guardar')).toBeDisabled();
  });
});

describe('the page', () => {
  it('reads what is saved, and saving the calendar goes to publish it', async () => {
    AvailabilityService.getAvailabilityWithFallback.mockResolvedValue({ blocks: [], connected: true });
    CalendarService.getSchedule.mockResolvedValue(CHOSEN);
    render(<I18nProvider><AvailabilitySettings publish /></I18nProvider>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Configuración' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/Recursos/)).toBeChecked();
    expect(radio('Hasta 1 h 30')).toBeChecked();
    fireEvent.click(button('Guardar y publicar'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/tutor/disponibilidad?calendar_connected=true'));
  });

  it('says that it could not load, and tries again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    AvailabilityService.getAvailabilityWithFallback.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ blocks: [], connected: false });
    CalendarService.getSchedule.mockResolvedValue(null);
    render(<I18nProvider><AvailabilitySettings /></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));
    expect(await screen.findByRole('radio', { name: 'Hasta 2 h' })).toBeChecked();
    console.error.mockRestore();
  });
});
