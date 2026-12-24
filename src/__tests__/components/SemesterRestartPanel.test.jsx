/** Start of the semester in Personas → Tutores (plan F9.8), with the real Spanish texts. */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SemesterRestartPanel from '@/app/home/admin/users/_components/SemesterRestartPanel';
import { AdminService } from '@/app/services/core/AdminService';
import { ONBOARDING_STEPS } from '@/shared/tutors/onboarding';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

jest.mock('@/app/services/core/AdminService', () => ({
  AdminService: { getSemesterStatus: jest.fn(), restartSemester: jest.fn() },
}));
const mockUser = { current: { isAdmin: true, isTutor: true } };
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser.current }) }));
jest.mock('@/lib/i18n', () => {
  const texts = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], texts) ?? key;
  const t = (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`);
  return { useI18n: () => ({ t, formatDate: () => '15 de julio de 2027' }) };
});

const STATUS = {
  success: true,
  last: null,
  hours: { tutors: 16, blocks: 203 },
  total: 25,
  pending: [{ id: 't1', name: 'Ana', email: 'ana@x', missing: ['howToUse', 'availability'] }],
};
const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Reiniciar semestre' }));
  return screen.getByRole('alertdialog');
};
const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Borrar horarios y reiniciar' }));
const type = (value) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });

beforeEach(() => {
  jest.clearAllMocks();
  AdminService.getSemesterStatus.mockResolvedValue(STATUS);
});

it('says who is missing which steps', async () => {
  render(<SemesterRestartPanel />);
  expect(await screen.findByText('24 de 25 tutores tienen todo listo')).toBeInTheDocument();
  expect(screen.getByText('Todavía no se ha hecho ningún reinicio.')).toBeInTheDocument();
  expect(screen.getByText('Ana')).toBeInTheDocument();
  expect(screen.getByText('Video: la página')).toBeInTheDocument();
  expect(screen.getByText('Horario')).toBeInTheDocument();
});

it('says how much it deletes, and does nothing until the word is typed', async () => {
  render(<SemesterRestartPanel />);
  expect(await openDialog()).toHaveTextContent('203 bloques de 16 tutores');
  confirm();
  type('reinicia');
  confirm();
  expect(screen.getByRole('alert')).toHaveTextContent('Escribe REINICIAR');
  expect(AdminService.restartSemester).not.toHaveBeenCalled();
});

it('restarts, says what it did and reloads the list below', async () => {
  AdminService.restartSemester.mockResolvedValue({ success: true, tutorCount: 25, blockCount: 203 });
  const onRestarted = jest.fn();
  render(<SemesterRestartPanel onRestarted={onRestarted} />);
  await openDialog();
  type(' reiniciar ');
  confirm();
  expect(await screen.findByRole('status')).toHaveTextContent('se borraron 203 bloques de horario y 25 tutores');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(onRestarted).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(AdminService.getSemesterStatus).toHaveBeenCalledTimes(2));
});

it.each([
  [{ success: false, error: 'RESTARTED_RECENTLY', status: 409 }, 'hace menos de una hora'],
  [{ success: false, status: 500 }, 'No se borró nada'],
])('keeps the dialog open and explains the failure', async (answer, text) => {
  AdminService.restartSemester.mockResolvedValue(answer);
  render(<SemesterRestartPanel />);
  await openDialog();
  type('REINICIAR');
  confirm();
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});

it('offers the preview only to an admin who is also a tutor', async () => {
  const first = render(<SemesterRestartPanel />);
  expect(await screen.findByRole('link', { name: 'Ver como tutor nuevo' })).toHaveAttribute('href', '/tutor/inicio?vista=primeros-pasos#primeros-pasos');
  first.unmount();
  mockUser.current = { isAdmin: true, isTutor: false };
  render(<SemesterRestartPanel />);
  await screen.findByRole('button', { name: 'Reiniciar semestre' });
  expect(screen.queryByRole('link', { name: 'Ver como tutor nuevo' })).not.toBeInTheDocument();
});

it('every step has a name in both languages', () => {
  for (const texts of [es, en]) {
    for (const step of ONBOARDING_STEPS) {
      expect(texts.admin.tutors.semester.steps[step]).toBeTruthy();
      expect(texts.tutorHome.onboarding.steps[step]).toMatchObject({ title: expect.any(String), cta: expect.any(String) });
    }
  }
});
