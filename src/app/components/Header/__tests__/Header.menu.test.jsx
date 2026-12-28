/** Menu of each role and the dot on "Inicio", which goes away by itself once its cause is solved. */
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { AvailabilityService } from '../../../services/core/AvailabilityService';
import { TutorOnboardingService } from '../../../services/core/TutorOnboardingService';

let mockUser;
jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../context/SecureAuthContext', () => ({
  useAuth: () => ({ user: mockUser, logout: jest.fn(), loading: false }),
}));
jest.mock('../../NotificationDropdown/NotificationDropdown', () => ({ __esModule: true, default: () => null }));
jest.mock('../../LocaleSwitcher', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../services/core/NotificationService', () => ({ NotificationService: {} }));
jest.mock('../../../services/core/AvailabilityService', () => ({ AvailabilityService: { getMyAvailabilityStatus: jest.fn() } }));
jest.mock('../../../services/core/TutorOnboardingService', () => ({ TutorOnboardingService: { getMine: jest.fn() } }));

// The real Spanish texts: the default language here is the browser's.
jest.mock('../../../../lib/i18n', () => {
  const es = jest.requireActual('../../../../lib/i18n/locales/es.json');
  return { useI18n: () => ({ locale: 'es', t: (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key }) };
});

import Header from '../Header';

const HIDDEN = { isListed: false, hiddenReasons: ['photo'] };
const LISTED = { isListed: true, hiddenReasons: [] };
const PENDING = /Hay algo pendiente/;

let id = 0;
async function open({ role, availability = LISTED, ...user }) {
  id += 1;
  mockUser = {
    uid: `user-${id}`, isLoggedIn: true, isAdmin: false, isTutorApproved: role === 'tutor' || Boolean(user.approved),
    name: 'Ana', careerId: 'c1', phoneNumber: '+57 300 000 0000', profilePictureUrl: null, ...user,
  };
  localStorage.setItem('rol', role);
  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue(availability);
  TutorOnboardingService.getMine.mockResolvedValue({ steps: [], restartedAt: null });
  let view;
  await act(async () => { view = render(<Header />); });
  return view.container;
}
/** Every menu (computer and phone), as its list of names. */
const menus = (container) => [...container.querySelectorAll('nav')]
  .map((nav) => within(nav).queryAllByRole('link', { hidden: true }).map((a) => a.textContent.replace(PENDING, '').trim()))
  .filter((names) => names.includes('Inicio'));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});

it('test_should_name_the_sections_of_a_tutor', async () => {
  expect(menus(await open({ role: 'tutor' }))[0]).toEqual(['Inicio', 'Disponibilidad', 'Mis sesiones', 'Materias', 'Ingresos']);
});

it('test_should_name_the_sections_of_a_student', async () => {
  expect(menus(await open({ role: 'student' }))[0]).toEqual(['Inicio', 'Agendar', 'Mis sesiones']);
});

it('test_should_take_the_dot_away_without_a_reload_once_the_photo_is_there', async () => {
  await open({ role: 'tutor', availability: HIDDEN });
  expect(screen.getAllByText(PENDING).length).toBeGreaterThan(0);

  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue(LISTED);
  await act(async () => { window.dispatchEvent(new Event('availability-updated')); });
  expect(screen.queryByText(PENDING)).toBeNull();
});

it('test_should_not_show_an_up_to_date_tutor_any_dot', async () => {
  const container = await open({ role: 'tutor' });
  expect(container.querySelector('.pending-dot')).toBeNull();
});

it('test_should_tell_a_hidden_tutor_on_the_student_side_from_the_role_label', async () => {
  await open({ role: 'student', approved: true, availability: HIDDEN });
  const label = screen.getByRole('button', { name: /Cambiar a tutor/ });
  expect(label).toHaveAccessibleName(PENDING);
  expect(label.querySelector('.pending-dot')).not.toBeNull();
});

it('test_should_not_read_the_setup_of_someone_who_is_not_a_tutor', async () => {
  await open({ role: 'student' });
  expect(TutorOnboardingService.getMine).not.toHaveBeenCalled();
});

it('test_should_mark_the_home_of_a_student_with_an_incomplete_profile', async () => {
  await open({ role: 'student', phoneNumber: '' });
  expect(screen.getAllByText(PENDING).length).toBeGreaterThan(0);
});

it('test_should_never_mark_the_home_for_the_university_email', async () => {
  await open({ role: 'student', isUniversityVerified: false, universityEmail: null });
  expect(screen.queryByText(PENDING)).toBeNull();
});
