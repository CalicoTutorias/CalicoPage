/**
 * Disponibilidad: the calendar and its windows.
 * Coming back from Google's consent screen: connecting is enough, the tutor
 * must not press «Sincronizar» too (tutor feedback).
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import UnifiedAvailability from '@/app/components/UnifiedAvailability/UnifiedAvailability';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import CalendarService from '@/app/services/integrations/CalendarService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/context/SecureAuthContext', () => {
  const user = { uid: 'tutor-1' };
  return { useAuth: () => ({ user }) };
});
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getAvailabilityWithFallback: jest.fn(), intelligentSync: jest.fn(), deleteAvailability: jest.fn() },
}));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getTutorSessions: jest.fn().mockResolvedValue([]) },
}));
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true, default: { getSchedule: jest.fn() },
}));
jest.mock('@/app/components/UnifiedAvailability/SettingsPanel', () => function Panel({ publish, onSaved, onClose }) {
  return (
    <div data-testid="panel" data-publish={String(publish)}>
      <button type="button" onClick={() => { onSaved({ preferences: { maxHoursPerDay: 7 } }); onClose(); }}>save</button>
    </div>
  );
});
jest.mock('@/app/components/SessionDetailView/SessionDetailView', () => function Detail({ session }) {
  return <div data-testid="detail">{session.id}</div>;
});

async function open({ url, connected = true, schedule, blocks = [], sessions = [] }) {
  window.history.replaceState(null, '', url);
  AvailabilityService.getAvailabilityWithFallback.mockResolvedValue({ blocks, connected, connectionStatus: connected ? 'connected' : 'not_connected' });
  CalendarService.getSchedule.mockResolvedValue(schedule);
  TutoringSessionService.getTutorSessions.mockResolvedValue(sessions);
  render(<I18nProvider><UnifiedAvailability /></I18nProvider>);
  await screen.findByRole('heading', { name: 'Disponibilidad' });
  await act(async () => {});
}
const BACK = '/tutor/disponibilidad?calendar_connected=true';
const CHOSEN = { calendarSyncIds: ['personal'], calendarSyncMode: 'busy_paused' };

beforeEach(() => {
  jest.clearAllMocks();
  AvailabilityService.intelligentSync.mockResolvedValue({ success: true, mode: 'busy', total: 5, calendarNames: ['Personal'] });
});

it('with the calendars already chosen, it syncs once by itself and says so', async () => {
  await open({ url: BACK, schedule: CHOSEN });
  await waitFor(() => expect(AvailabilityService.intelligentSync).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/Tu horario quedó publicado/)).toBeInTheDocument();
  expect(screen.queryByTestId('panel')).toBeNull();
  expect(window.location.search).toBe(''); // a reload is not another connection
});

it('without calendars chosen, it opens the settings to publish instead', async () => {
  await open({ url: BACK, schedule: { calendarSyncIds: [] } });
  expect(screen.getByTestId('panel')).toHaveAttribute('data-publish', 'true');
  expect(AvailabilityService.intelligentSync).not.toHaveBeenCalled();
});

it.each([
  ['a normal visit', { url: '/tutor/disponibilidad', schedule: CHOSEN }],
  ['a connection that did not stay', { url: BACK, connected: false, schedule: CHOSEN }],
])('%s does neither', async (_name, props) => {
  await open(props);
  expect(AvailabilityService.intelligentSync).not.toHaveBeenCalled();
  expect(screen.queryByTestId('panel')).toBeNull();
});

describe('the calendar', () => {
  const VISIT = '/tutor/disponibilidad';
  const today = new Date();
  const iso = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const own = { id: 'own', dayOfWeek: today.getDay(), startTime: '08:00:00', endTime: '12:00:00', recurring: true, source: 'manual' };
  const published = { ...own, id: 'sync', startTime: '10:00:00', recurring: false, specificDate: iso, source: 'calendar_sync' };
  const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

  it('says the state in one line, and the new limit once the settings are saved', async () => {
    await open({ url: VISIT, connected: false, schedule: { maxSessionMinutes: 90, maxHoursPerDay: 4 } });
    expect(screen.getByText(/Google Calendar sin conectar · Tutorías de hasta 1 h 30 · Máximo 4 h al día/)).toBeInTheDocument();
    press('Configurar');
    expect(screen.getByTestId('panel')).toHaveAttribute('data-publish', 'false');
    press('save');
    expect(screen.getByText(/Máximo 7 h al día/)).toBeInTheDocument();
    expect(AvailabilityService.intelligentSync).not.toHaveBeenCalled();
  });

  it('a free block opens to change or remove it, and the week reloads', async () => {
    AvailabilityService.deleteAvailability.mockResolvedValue({ success: true });
    await open({ url: VISIT, connected: false, blocks: [own] });
    press('Libre, 08:00–12:00');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Quitar horario' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(AvailabilityService.deleteAvailability).toHaveBeenCalledWith('own');
    expect(AvailabilityService.getAvailabilityWithFallback).toHaveBeenCalledTimes(2);
  });

  it('what Google takes is not changed here and says so; the tutor can still get to their hours', async () => {
    await open({ url: VISIT, schedule: { calendarSyncIds: ['p'], calendarSyncMode: 'busy' }, blocks: [own, published] });
    press('Ocupado por Google, 08:00–10:00');
    expect(screen.getByRole('dialog')).toHaveTextContent('No se cambia desde Calico');
    expect(screen.queryByRole('button', { name: 'Quitar horario' })).toBeNull();
    press('Cambiar mis horas');
    expect(screen.getByLabelText('Hora inicio')).toHaveValue('08:00');
    expect(screen.getByRole('dialog')).toHaveTextContent('Google les quita tus eventos');
  });

  it('when events mean busy, a change of hours syncs again', async () => {
    AvailabilityService.deleteAvailability.mockResolvedValue({ success: true });
    await open({ url: VISIT, schedule: { calendarSyncIds: ['p'], calendarSyncMode: 'busy' }, blocks: [own, published] });
    press('Libre, 10:00–12:00');
    press('Quitar horario');
    await waitFor(() => expect(AvailabilityService.intelligentSync).toHaveBeenCalledTimes(1));
    await act(async () => {});
  });

  it('a booking opens its detail', async () => {
    const at = (hour) => `${iso}T${hour}:00:00-05:00`;
    await open({
      url: VISIT, connected: false, blocks: [own],
      sessions: [{ id: 's1', status: 'Pending', startTimestamp: at('09'), endTimestamp: at('10'), course: { name: 'Cálculo' } }],
    });
    press('Reservado, 09:00–10:00, Cálculo, Pendiente');
    expect(screen.getByTestId('detail')).toHaveTextContent('s1');
  });

  it('an expired connection offers to connect again', async () => {
    await open({ url: VISIT, connected: false, blocks: [own] });
    expect(screen.queryByText('Volver a conectar')).toBeNull();
    AvailabilityService.getAvailabilityWithFallback.mockResolvedValue({ blocks: [own], connected: false, connectionStatus: 'reauth_required' });
    await act(async () => { window.dispatchEvent(new Event('calendar-status-update')); });
    press('Volver a conectar');
    expect(screen.getByTestId('panel')).toBeInTheDocument();
  });

  it('explains how it works in three steps', async () => {
    await open({ url: VISIT, connected: false });
    press('¿Cómo funciona?');
    expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('says that it could not load, and tries again', async () => {
    window.history.replaceState(null, '', VISIT);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    AvailabilityService.getAvailabilityWithFallback.mockRejectedValueOnce(new Error('offline'));
    render(<I18nProvider><UnifiedAvailability /></I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));
    expect(await screen.findByRole('heading', { name: 'Disponibilidad' })).toBeInTheDocument();
    console.error.mockRestore();
  });
});
