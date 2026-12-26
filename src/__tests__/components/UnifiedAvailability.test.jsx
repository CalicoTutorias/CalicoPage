/**
 * Coming back from Google's consent screen: connecting is enough, the tutor
 * must not press «Sincronizar calendario» too (tutor feedback).
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import UnifiedAvailability from '@/app/components/UnifiedAvailability/UnifiedAvailability';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import CalendarService from '@/app/services/integrations/CalendarService';
import { I18nProvider } from '@/lib/i18n';

jest.unmock('@/lib/i18n');
jest.mock('@/app/context/SecureAuthContext', () => {
  const user = { uid: 'tutor-1' };
  return { useAuth: () => ({ user }) };
});
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getAvailabilityWithFallback: jest.fn(), intelligentSync: jest.fn(), stopAutoSync: jest.fn() },
}));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getTutorSessions: jest.fn().mockResolvedValue([]) },
}));
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true, default: { getSchedule: jest.fn() },
}));
jest.mock('@/app/components/GoogleCalendarButton/GoogleCalendarButton', () => () => null);
jest.mock('@/app/components/SessionPreferencesCard/SessionPreferencesCard', () => () => null);
jest.mock('@/app/components/CalendarPickerModal/CalendarPickerModal', () => function Picker() {
  return <div data-testid="picker" />;
});

async function open({ url, connected = true, schedule }) {
  window.history.replaceState(null, '', url);
  AvailabilityService.getAvailabilityWithFallback.mockResolvedValue({ availabilitySlots: [], blocks: [], connected });
  CalendarService.getSchedule.mockResolvedValue(schedule);
  render(<I18nProvider><UnifiedAvailability /></I18nProvider>);
  await screen.findByText('Horarios disponibles');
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
  expect(screen.queryByTestId('picker')).toBeNull();
  expect(window.location.search).toBe(''); // a reload is not another connection
});

it('without calendars chosen, it opens the window instead', async () => {
  await open({ url: BACK, schedule: { calendarSyncIds: [] } });
  expect(screen.getByTestId('picker')).toBeInTheDocument();
  expect(AvailabilityService.intelligentSync).not.toHaveBeenCalled();
});

it.each([
  ['a normal visit', { url: '/tutor/disponibilidad', schedule: CHOSEN }],
  ['a connection that did not stay', { url: BACK, connected: false, schedule: CHOSEN }],
])('%s does neither', async (_name, props) => {
  await open(props);
  expect(AvailabilityService.intelligentSync).not.toHaveBeenCalled();
  expect(screen.queryByTestId('picker')).toBeNull();
});
