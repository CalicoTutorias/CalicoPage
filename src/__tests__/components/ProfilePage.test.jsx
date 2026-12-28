/** "Mi perfil": its three parts in both roles, the forms and the links to one part. */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import es from '@/lib/i18n/locales/es.json';
import Profile from '@/app/home/profile/page';
import { authFetch } from '@/app/services/authFetch';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import { UniversityEmailService } from '@/app/services/core/UniversityEmailService';
import { UserService } from '@/app/services/core/UserService';
import { AuthService } from '@/app/services/utils/AuthService';

// Real Spanish strings, with {var} interpolation.
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  const value = {
    locale: 'es',
    t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
  };
  return { useI18n: () => value };
});
jest.mock('next/navigation', () => {
  const router = { push: jest.fn() };
  return { useRouter: () => router };
});
let mockAuth;
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/app/services/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getMyAvailabilityStatus: jest.fn(), getMySchedule: jest.fn() },
}));
jest.mock('@/app/services/integrations/CalendarService', () => ({
  __esModule: true, default: { checkConnection: jest.fn(async () => ({ connected: false, status: 'not_connected' })) },
}));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: { listMine: jest.fn(), getMyStudentRating: jest.fn() },
}));
jest.mock('@/app/services/core/UniversityEmailService', () => ({
  UniversityEmailService: { getStatus: jest.fn(), requestVerification: jest.fn() },
}));
jest.mock('@/app/services/core/UserService', () => ({ UserService: { updateUser: jest.fn() } }));
jest.mock('@/app/services/utils/AuthService', () => ({ AuthService: { changePassword: jest.fn() } }));

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const PAST = [
  { id: 's1', status: 'Accepted', courseId: 'c1', startTimestamp: ago(26), endTimestamp: ago(24.5) },
  { id: 's2', status: 'Completed', courseId: 'c2', startTimestamp: ago(50), endTimestamp: ago(49) },
];
const NEXT = { id: 's3', status: 'Accepted', courseId: 'c1', startTimestamp: ago(-24), endTimestamp: ago(-25) };

const STUDENT = {
  isLoggedIn: true, uid: 'u1', name: 'Ana Ruiz', email: 'ana@gmail.com', phone: '3001234567',
  isTutor: false, tutorApplicationStatus: null, career: { name: 'Matemáticas' }, verifiedUniversity: null, tutorProfile: null,
};
const TUTOR = {
  ...STUDENT, isTutor: true, profilePictureUrl: 'https://example.com/ana.jpg',
  tutorProfile: { bio: 'Enseño con ejercicios.', llave: '@ana', review: '4.50', numReview: 3 },
};

function open(user, { role = 'student', hash = '' } = {}) {
  localStorage.setItem('rol', role);
  window.history.replaceState(null, '', `/home/profile${hash}`);
  mockAuth = {
    user, loading: false, logout: jest.fn(), setUserField: jest.fn(), refreshUserData: jest.fn().mockResolvedValue(true),
  };
  return render(<Profile />);
}
const region = (name) => screen.findByRole('region', { name });
const metric = async (part, label) => (await within(part).findByText(label)).parentElement;

beforeEach(() => {
  jest.clearAllMocks();
  Element.prototype.scrollIntoView = jest.fn();
  TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: PAST });
  TutoringSessionService.getMyStudentRating.mockResolvedValue({ average: 4.75, count: 2 });
  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue({ status: 'ok', hours: 12, thresholdHours: 10, isListed: true });
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  UniversityEmailService.getStatus.mockResolvedValue({ ok: true, status: { email: null, pendingEmail: null } });
  UserService.updateUser.mockResolvedValue({ success: true });
  authFetch.mockResolvedValue({ status: 200, data: { success: true } });
});

describe('cómo voy', () => {
  it('test_should_show_the_figures_of_a_student_with_what_each_one_means', async () => {
    open(STUDENT);
    const part = await region('Cómo voy');
    expect(await within(part).findByText('2 h 30')).toBeInTheDocument();
    expect(await metric(part, 'Tutorías tomadas')).toHaveTextContent('2Las que ya terminaron');
    expect(await metric(part, 'Horas de estudio')).toHaveTextContent('Lo que duraron');
    expect(await metric(part, 'Materias')).toHaveTextContent('2Materias distintas');
    expect(await metric(part, 'Mi calificación')).toHaveTextContent('4,8Promedio de tus tutores. Es privada');
    expect(TutoringSessionService.listMine).toHaveBeenCalledWith('student');
  });

  it('test_should_use_the_public_rating_and_the_sessions_given_for_a_tutor', async () => {
    open(TUTOR, { role: 'tutor' });
    const part = await region('Cómo voy');
    expect(await within(part).findByText('4,5')).toBeInTheDocument();
    expect(await metric(part, 'Tutorías dictadas')).toHaveTextContent('2');
    expect(TutoringSessionService.listMine).toHaveBeenCalledWith('tutor');
    expect(TutoringSessionService.getMyStudentRating).not.toHaveBeenCalled();
  });

  it('test_should_invite_to_the_first_session_instead_of_showing_zeros', async () => {
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: [] });
    open(STUDENT);
    expect(await screen.findByRole('link', { name: 'Buscar materia' })).toHaveAttribute('href', '/home/buscar-tutores');
    expect(screen.queryByText('Tutorías tomadas')).not.toBeInTheDocument();
  });

  it('test_should_not_ask_for_a_first_session_that_is_already_booked', async () => {
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: [NEXT] });
    open(STUDENT);
    expect(await screen.findByText('Ya tienes una tutoría agendada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver mis sesiones' })).toHaveAttribute('href', '/home/history');
  });

  it('test_should_offer_to_retry_when_the_sessions_do_not_load', async () => {
    TutoringSessionService.listMine.mockResolvedValueOnce({ success: false, sessions: [] });
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: es.common.retry }));
    expect(await screen.findByText('2 h 30')).toBeInTheDocument();
  });

  it.each([
    [{ average: 0, count: 0 }, 'Aún sin calificaciones'],
    [null, 'No la pudimos cargar'],
  ])('test_should_tell_no_rating_from_a_rating_that_did_not_load', async (rating, text) => {
    TutoringSessionService.getMyStudentRating.mockResolvedValue(rating);
    open(STUDENT);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe('editar', () => {
  const save = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' })); }); };

  it('test_should_save_only_name_and_phone_for_a_student', async () => {
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil' }));
    expect(screen.queryByLabelText('Llave Bre-B')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Ana R.' } });
    await save();
    expect(UserService.updateUser).toHaveBeenCalledWith('u1', { name: 'Ana R.', phoneNumber: '3001234567' });
    expect(authFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('test_should_save_the_description_and_the_key_of_a_tutor', async () => {
    open(TUTOR, { role: 'tutor' });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil' }));
    fireEvent.change(screen.getByLabelText('Llave Bre-B'), { target: { value: ' ' } });
    await save();
    expect(JSON.parse(authFetch.mock.calls[0][1].body)).toEqual({ bio: 'Enseño con ejercicios.', llave: null });
    expect(mockAuth.refreshUserData).toHaveBeenCalled();
  });

  it('test_should_keep_the_form_open_with_the_message_of_the_server', async () => {
    authFetch.mockResolvedValue({ status: 401, data: { success: false, error: 'Invalid token' } });
    open(TUTOR, { role: 'tutor' });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil' }));
    await save();
    expect(screen.getByRole('alert')).toHaveTextContent('Tu sesión expiró');
    expect(screen.getByRole('dialog', { name: 'Editar perfil' })).toBeInTheDocument();
  });

  it('test_should_explain_a_wrong_current_password', async () => {
    AuthService.changePassword.mockRejectedValue(new Error('CURRENT_PASSWORD_INCORRECT'));
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar contraseña' }));
    const dialog = within(screen.getByRole('dialog'));
    for (const label of ['Contraseña actual', 'Nueva contraseña', 'Confirmar nueva contraseña']) {
      fireEvent.change(dialog.getByLabelText(label), { target: { value: 'unaClaveLarga123' } });
    }
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Cambiar contraseña' })); });
    expect(dialog.getByRole('alert')).toHaveTextContent('La contraseña actual es incorrecta.');
  });
});

describe('correo universitario', () => {
  const ASK = 'Confirma tu correo educativo para verificar tu identidad.';

  it('test_should_ask_for_it_and_send_the_link', async () => {
    UniversityEmailService.requestVerification.mockResolvedValue({ ok: true, status: { email: null, pendingEmail: 'a.ruiz@uniandes.edu.co' } });
    open(STUDENT);
    expect(await screen.findByText(ASK)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    fireEvent.change(screen.getByLabelText('Correo universitario'), { target: { value: 'a.ruiz@uniandes.edu.co' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Enviar verificación' })); });
    expect(UniversityEmailService.requestVerification).toHaveBeenCalledWith('a.ruiz@uniandes.edu.co');
    expect(screen.getByText(/Falta confirmar a\.ruiz@uniandes\.edu\.co/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar correo' })).toBeInTheDocument();
  });

  it('test_should_refuse_another_domain_without_asking_the_server', async () => {
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    fireEvent.change(screen.getByLabelText('Correo universitario'), { target: { value: 'ana@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar verificación' }));
    expect(screen.getByRole('alert')).toHaveTextContent('@uniandes.edu.co');
    expect(UniversityEmailService.requestVerification).not.toHaveBeenCalled();
  });

  it.each([
    ['signed up with it', { email: 'a.ruiz@uniandes.edu.co' }],
    ['already confirmed it', { verifiedUniversity: 'uniandes' }],
  ])('test_should_ask_nothing_to_who_%s', async (_, fields) => {
    open({ ...STUDENT, ...fields });
    await screen.findByText('2 h 30');
    expect(screen.queryByText(ASK)).not.toBeInTheDocument();
    expect(UniversityEmailService.getStatus).not.toHaveBeenCalled();
  });
});

describe('enlaces directos', () => {
  const scrolledTo = () => Element.prototype.scrollIntoView.mock.contexts.map((el) => el.id);

  it.each(['correo-universitario', 'profile-photo'])('test_should_go_to_%s', async (anchor) => {
    open(STUDENT, { hash: `#${anchor}` });
    await waitFor(() => expect(scrolledTo()).toEqual([anchor]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('test_should_still_land_on_the_email_when_it_is_confirmed', async () => {
    open({ ...STUDENT, verifiedUniversity: 'uniandes' }, { hash: '#correo-universitario' });
    await waitFor(() => expect(scrolledTo()).toEqual(['correo-universitario']));
  });

  it('test_should_open_the_form_from_the_description_link', async () => {
    open(TUTOR, { role: 'tutor', hash: '#sobre-mi' });
    expect(await screen.findByRole('dialog', { name: 'Editar perfil' })).toBeInTheDocument();
    expect(scrolledTo()).toEqual(['sobre-mi']);
  });
});

describe('mi cuenta', () => {
  it('test_should_let_an_approved_tutor_change_view_and_add_the_missing_key', async () => {
    open({ ...TUTOR, tutorProfile: { ...TUTOR.tutorProfile, llave: null } }, { role: 'tutor' });
    const part = await region('Mi cuenta');
    expect(within(part).getByRole('button', { name: 'Cambiar a estudiante' })).toBeInTheDocument();
    fireEvent.click(within(part).getByRole('button', { name: 'Agregar llave Bre-B' }));
    expect(screen.getByRole('dialog', { name: 'Editar perfil' })).toBeInTheDocument();
    await screen.findByText('Hasta 2 h');
  });

  it.each([
    [null, 'Ir al formulario'],
    ['Rejected', 'Aplicar'],
  ])('test_should_link_to_the_application_when_it_is_%s', async (tutorApplicationStatus, name) => {
    open({ ...STUDENT, tutorApplicationStatus });
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', '/home/apply-tutor');
    await screen.findByText('2 h 30');
  });

  it('test_should_say_an_application_is_under_review', async () => {
    open({ ...STUDENT, tutorApplicationStatus: 'Pending' });
    expect(await screen.findByText('Solicitud en revisión')).toBeInTheDocument();
    await screen.findByText('2 h 30');
  });
});
