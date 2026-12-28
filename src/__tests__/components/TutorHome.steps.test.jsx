/**
 * The two states of the tutor home (PR 8) with the real Spanish texts: only the
 * first steps while a required one is missing, or the normal home, where what
 * the tutor lost is one line and a new step is a small card.
 */

import { act, render, screen } from '@testing-library/react';
import TutorHome from '@/app/components/TutorHome/TutorHome';
import { authFetch } from '@/app/services/authFetch';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { TutorOnboardingService } from '@/app/services/core/TutorOnboardingService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import routes from '@/routes';
import { ONBOARDING_STEPS, firstStepsState, missesRequiredStep } from '@/shared/tutors/onboarding';

jest.mock('@/app/services/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('@/app/services/core/TutorOnboardingService', () => ({ TutorOnboardingService: { getMine: jest.fn(), check: jest.fn() } }));
jest.mock('@/app/services/core/AvailabilityService', () => ({ AvailabilityService: { getMyAvailabilityStatus: jest.fn() } }));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { getTutorSessions: jest.fn(), getTutorDashboardStats: jest.fn() },
}));
const mockAuth = { current: null };
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockAuth.current }) }));
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      locale: 'es',
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
      formatDate: (value, options) => new Date(value).toLocaleDateString('es-CO', options),
      formatCurrency: (n) => `$${n}`,
    }),
  };
});
jest.mock('@/app/components/SessionsPanel/SessionsPanel', () => function SessionsPanel() { return <div>panel de sesiones</div>; });
jest.mock('@/app/components/SessionsPanel/SessionItem', () => function SessionItem({ session }) { return <div>clase de {session.course.name}</div>; });
jest.mock('@/app/components/SessionDetailView/SessionDetailView', () => () => null);
jest.mock('@/app/components/RescheduleRequest/PendingRescheduleRequests', () => () => null);

const steps = (missing, extra = {}) => ({
  steps: ONBOARDING_STEPS.map((id) => ({ id, done: !missing.includes(id) })),
  calendarNeedsReconnect: false,
  restartedAt: null,
  ...extra,
});
const LISTED = {
  status: 'ok', hours: 20, hasAnyBlocks: true, minListingHours: 3, windowDays: 7, isListed: true, hiddenReasons: [],
};
const NO_SCHEDULE = { ...LISTED, status: 'not_configured', hours: 0, hasAnyBlocks: false, isListed: false, hiddenReasons: ['availability'] };
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const booked = { id: 's1', status: 'Accepted', startTimestamp: inHours(5), endTimestamp: inHours(6), course: { name: 'Cálculo' } };

let tutor = 0;
async function open({ onboarding, availability = LISTED, held = 0, sessions = [], admin = false }) {
  tutor += 1; // the setup is kept per tutor between visits
  mockAuth.current = { isLoggedIn: true, uid: `tutor-${tutor}`, isAdmin: admin };
  TutorOnboardingService.getMine.mockResolvedValue(onboarding);
  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue(availability);
  TutoringSessionService.getTutorSessions.mockResolvedValue(sessions);
  TutoringSessionService.getTutorDashboardStats.mockResolvedValue({
    scheduled: 0, held, totalEarnings: 0, weeklySessions: 0, weeklyEarnings: 0, studentRetention: null,
  });
  await act(async () => { render(<TutorHome userName="Ana" />); });
}

const firstSteps = () => screen.queryByRole('region', { name: 'Tus primeros pasos' });
const dashboard = () => screen.queryByText('panel de sesiones');

beforeEach(() => {
  jest.clearAllMocks();
  authFetch.mockResolvedValue({ ok: true, data: { success: true, courses: [], profile: {} } });
  window.history.replaceState(null, '', '/tutor/inicio');
});

it('test_should_show_a_new_tutor_only_the_greeting_and_the_steps', async () => {
  await open({ onboarding: steps(['courses', 'calendar', 'availability', 'photo', 'payoutKey']), availability: NO_SCHEDULE });

  expect(firstSteps()).toBeInTheDocument();
  expect(screen.getByText('Te faltan 5 pasos para dejar todo listo.')).toBeInTheDocument();
  expect(dashboard()).toBeNull();
  expect(screen.queryByText('Tus próximas tutorías')).toBeNull();
});

it('test_should_keep_the_booked_sessions_above_the_steps_of_a_half_done_tutor', async () => {
  await open({ onboarding: steps(['photo']), held: 1, sessions: [booked] });

  const session = screen.getByText('clase de Cálculo');
  expect(session.compareDocumentPosition(firstSteps()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('Te falta un paso para dejar todo listo.')).toBeInTheDocument();
  expect(dashboard()).toBeNull();
});

it('test_should_show_an_up_to_date_tutor_the_normal_home_without_any_notice', async () => {
  await open({ onboarding: steps([]), held: 3 });

  expect(dashboard()).toBeInTheDocument();
  expect(firstSteps()).toBeNull();
  expect(screen.queryByText(/no te encuentran|Te falta|Paso nuevo/)).toBeNull();
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('test_should_ask_only_for_the_description_when_nothing_else_is_missing', async () => {
  await open({ onboarding: steps(['bio']), held: 3 });

  expect(dashboard()).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Escribe tu descripción' })).toBeInTheDocument();
});

it('test_should_keep_on_the_home_a_tutor_who_taught_and_lost_the_schedule_with_one_line', async () => {
  await open({ onboarding: steps(['availability', 'bio']), availability: NO_SCHEDULE, held: 2 });

  expect(dashboard()).toBeInTheDocument();
  expect(firstSteps()).toBeNull();
  expect(screen.getByText('Los estudiantes no te encuentran en las búsquedas. Te falta publicar tu horario.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Publicar horario' })).toHaveAttribute('href', routes.TUTOR_DISPONIBILIDAD);
  expect(screen.queryByRole('complementary')).toBeNull(); // the description waits
});

it('test_should_say_that_google_disconnected_the_calendar_of_a_tutor_who_taught', async () => {
  await open({ onboarding: steps(['calendar'], { calendarNeedsReconnect: true }), held: 2 });

  expect(dashboard()).toBeInTheDocument();
  expect(screen.getByText(/Google Calendar está desconectado/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Reconectar' })).toHaveAttribute('href', routes.TUTOR_DISPONIBILIDAD);
});

it('test_should_say_how_many_hours_are_missing_and_go_away_when_they_are_published', async () => {
  const low = { ...LISTED, status: 'low', hours: 2, isListed: false, hiddenReasons: ['availability'] };
  await open({ onboarding: steps([]), availability: low, held: 2 });
  expect(screen.getByText(/Te falta tener al menos 3 h libres en los próximos 7 días/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Agregar horas' })).toBeInTheDocument();

  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue(LISTED);
  await act(async () => { window.dispatchEvent(new Event('availability-updated')); });
  expect(screen.queryByText(/Te falta/)).toBeNull();
});

it('test_should_send_every_tutor_back_to_the_steps_after_a_semester_restart', async () => {
  await open({
    onboarding: steps(['howToUse', 'principles', 'rules', 'availability'], { restartedAt: '2027-07-15T12:00:00.000Z' }),
    availability: { ...NO_SCHEDULE, hiddenReasons: ['onboarding', 'availability'] },
    held: 8,
  });

  expect(firstSteps()).toBeInTheDocument();
  expect(firstSteps()).toHaveTextContent('Te falta terminar los pasos del semestre (videos y reglas) y publicar tu horario.');
  expect(dashboard()).toBeNull();
});

it('test_should_preview_the_first_day_to_an_admin_without_showing_or_saving_theirs', async () => {
  window.history.replaceState(null, '', routes.TUTOR_FIRST_STEPS_PREVIEW);
  await open({ onboarding: steps([]), held: 3, sessions: [booked], admin: true });

  expect(screen.getByRole('note')).toHaveTextContent('Vista previa');
  expect(screen.getByText('0 de 9 listos')).toBeInTheDocument();
  expect(screen.queryByText('clase de Cálculo')).toBeNull();
  expect(TutorOnboardingService.check).not.toHaveBeenCalled();
});

it('test_should_not_preview_to_anyone_else', async () => {
  window.history.replaceState(null, '', routes.TUTOR_FIRST_STEPS_PREVIEW);
  await open({ onboarding: steps(['photo']) });

  expect(screen.queryByRole('note')).toBeNull();
  expect(screen.getByText('8 de 9 listos')).toBeInTheDocument();
});

it('test_should_show_the_normal_home_when_the_steps_cannot_be_read', async () => {
  await open({ onboarding: null, availability: null });
  expect(dashboard()).toBeInTheDocument();
});

describe('firstStepsState', () => {
  const info = { ...Object.fromEntries(ONBOARDING_STEPS.map((id) => [id, { required: id !== 'bio', since: '2026-12-22' }])) };
  const withNew = (since) => ({ ...info, quiz: { required: true, since } });
  const restartedAt = '2027-01-15T12:00:00.000Z';
  const missing = (...ids) => ({ restartedAt, steps: [...ONBOARDING_STEPS, 'quiz'].map((id) => ({ id, done: !ids.includes(id) })) });

  it('test_should_make_a_step_added_after_the_restart_a_small_card', () => {
    expect(firstStepsState(missing('quiz'), { held: 0, info: withNew('2027-03-01') }))
      .toEqual({ inFirstSteps: false, lapsed: [], newSteps: ['quiz'], recommended: [] });
  });

  it('test_should_make_it_one_more_step_for_who_has_not_finished_the_rest', () => {
    expect(firstStepsState(missing('quiz', 'photo'), { held: 0, info: withNew('2027-03-01') }))
      .toMatchObject({ inFirstSteps: true, newSteps: [] });
  });

  it('test_should_make_it_a_usual_step_after_the_next_restart', () => {
    expect(firstStepsState(missing('quiz'), { held: 5, info: withNew('2027-01-10') }).inFirstSteps).toBe(true);
  });

  it('test_should_treat_a_missing_schedule_as_a_first_step_only_when_they_never_taught', () => {
    const none = steps(['availability']);
    expect(firstStepsState(none, { held: 0 }).inFirstSteps).toBe(true);
    expect(firstStepsState(none, { held: 1 })).toMatchObject({ inFirstSteps: false, lapsed: ['availability'] });
    // Unknown because the figures failed: nobody is sent back by a network error.
    expect(firstStepsState(none).inFirstSteps).toBe(false);
  });

  it('test_should_never_need_the_description', () => {
    expect(firstStepsState(steps(['bio']), { held: 0 })).toMatchObject({ inFirstSteps: false, recommended: ['bio'] });
    expect(missesRequiredStep(steps(['bio']))).toBe(false);
    expect(missesRequiredStep(steps(['bio', 'photo']))).toBe(true);
  });
});
