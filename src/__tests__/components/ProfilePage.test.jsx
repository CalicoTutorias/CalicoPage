/** "Mi perfil": its parts in both roles, the forms and the links to one part. */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRouter } from 'next/navigation';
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
    formatDate: (value) => new Date(value).toISOString().slice(0, 10),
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
  TutoringSessionService: { listMine: jest.fn() },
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
const NEXT = { id: 's3', status: 'Accepted', courseId: 'c1', startTimestamp: ago(-24), endTimestamp: ago(-25), tutor: { name: 'Luis Gil' }, course: { name: 'Cálculo' } };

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
const figures = () => screen.getAllByRole('term').slice(0, 4).map((dt) => dt.parentElement.textContent);

beforeEach(() => {
  jest.clearAllMocks();
  Element.prototype.scrollIntoView = jest.fn();
  TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: PAST });
  AvailabilityService.getMyAvailabilityStatus.mockResolvedValue({ status: 'ok', hours: 12, thresholdHours: 10, isListed: true });
  AvailabilityService.getMySchedule.mockResolvedValue({ success: true, schedule: null });
  UniversityEmailService.getStatus.mockResolvedValue({ ok: true, status: { email: null, pendingEmail: null } });
  UserService.updateUser.mockResolvedValue({ success: true });
  authFetch.mockResolvedValue({ status: 200, data: { success: true } });
});

describe('cifras', () => {
  it('test_should_show_the_figures_of_a_student_and_never_a_rating', async () => {
    open(STUDENT);
    expect(await screen.findByText('2 h 30')).toBeInTheDocument();
    expect(figures()).toEqual(['Tutorías2', 'Horas2 h 30', 'Materias2']);
    expect(document.body).not.toHaveTextContent(/calificaci/i);
    expect(TutoringSessionService.listMine).toHaveBeenCalledWith('student');
  });

  it('test_should_not_show_the_rating_of_a_tutor_in_the_student_view', async () => {
    open(TUTOR);
    await screen.findByText('2 h 30');
    expect(document.body).not.toHaveTextContent(/calificaci/i);
  });

  it('test_should_add_the_public_rating_for_a_tutor', async () => {
    open(TUTOR, { role: 'tutor' });
    expect(await screen.findByText('2 h 30')).toBeInTheDocument();
    expect(figures()).toEqual(['Tutorías2', 'Horas2 h 30', 'Materias2', 'Calificación4,5']);
    expect(TutoringSessionService.listMine).toHaveBeenCalledWith('tutor');
    await screen.findByText('Hasta 2 h');
  });

  it('test_should_say_at_least_when_older_sessions_were_not_read', async () => {
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: Array.from({ length: 100 }, (_, i) => ({ ...PAST[1], id: `s${i}` })) });
    open(STUDENT);
    expect(await screen.findByText('100+')).toBeInTheDocument();
  });
});

describe('próximas tutorías', () => {
  it('test_should_list_the_next_three_the_first_one_first', async () => {
    const next = [4, 1, 3, 2].map((day) => ({
      ...NEXT, id: `n${day}`, course: { name: `Materia ${day}` }, startTimestamp: ago(-24 * day), endTimestamp: ago(-24 * day - 1),
    }));
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: [...next, { ...NEXT, id: 'x', status: 'Canceled' }, ...PAST] });
    open(STUDENT);
    const part = await region('Próximas tutorías');
    await within(part).findByText('Materia 1');
    expect(within(part).getAllByText(/^Materia \d$/).map((el) => el.textContent)).toEqual(['Materia 1', 'Materia 2', 'Materia 3']);
    expect(within(part).getByRole('link', { name: 'Ver todas' })).toHaveAttribute('href', '/home/history');
  });

  it('test_should_open_the_detail_of_a_session', async () => {
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: [NEXT] });
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: /Cálculo/ }));
    expect(useRouter().push).toHaveBeenCalledWith('/sessions/s3/detail');
  });

  it.each([
    [STUDENT, 'student', 'Buscar materia', '/home/buscar-tutores'],
    [TUTOR, 'tutor', 'Ir a Disponibilidad', '/tutor/disponibilidad'],
  ])('test_should_show_the_way_to_get_one_and_no_zeros', async (user, role, name, href) => {
    TutoringSessionService.listMine.mockResolvedValue({ success: true, sessions: [] });
    open(user, { role });
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', href);
    expect(screen.queryByText('Horas')).not.toBeInTheDocument();
    if (role === 'tutor') await screen.findByText('Hasta 2 h');
  });

  it('test_should_offer_to_retry_when_the_sessions_do_not_load', async () => {
    TutoringSessionService.listMine.mockResolvedValueOnce({ success: false, sessions: [] });
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: es.common.retry }));
    expect(await screen.findByText('2 h 30')).toBeInTheDocument();
  });
});

describe('editar', () => {
  const save = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' })); }); };

  it('test_should_save_only_the_personal_data_for_a_student', async () => {
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil' }));
    expect(screen.queryByLabelText('Llave Bre-B')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Ana R.' } });
    await save();
    expect(UserService.updateUser).toHaveBeenCalledWith('u1', { name: 'Ana R.', phoneNumber: '3001234567', university: null });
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
  const ASK = es.university.description;
  const UNIANDES = { ...STUDENT, university: 'uniandes' };

  it('test_should_ask_for_it_and_send_the_link', async () => {
    UniversityEmailService.requestVerification.mockResolvedValue({ ok: true, status: { email: null, pendingEmail: 'a.ruiz@uniandes.edu.co' } });
    open(UNIANDES);
    expect(await screen.findByText(ASK)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    fireEvent.change(screen.getByLabelText('Correo universitario'), { target: { value: 'a.ruiz@uniandes.edu.co' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Enviar verificación' })); });
    expect(UniversityEmailService.requestVerification).toHaveBeenCalledWith('a.ruiz@uniandes.edu.co');
    expect(screen.getByText(/Falta confirmar a\.ruiz@uniandes\.edu\.co/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar correo' })).toBeInTheDocument();
  });

  it('test_should_refuse_another_domain_without_asking_the_server', async () => {
    open(UNIANDES);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    fireEvent.change(screen.getByLabelText('Correo universitario'), { target: { value: 'ana@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar verificación' }));
    expect(screen.getByRole('alert')).toHaveTextContent(es.university.errors.DOMAIN_NOT_ALLOWED);
    expect(UniversityEmailService.requestVerification).not.toHaveBeenCalled();
  });

  it.each([
    ['signed up with it', { email: 'a.ruiz@uniandes.edu.co' }],
    ['already confirmed it', { verifiedUniversity: 'uniandes' }],
    ['chose a university we cannot verify', { university: 'javeriana' }],
    ['did not say their university', { university: null }],
  ])('test_should_ask_nothing_to_who_%s', async (_, fields) => {
    open({ ...UNIANDES, ...fields });
    await screen.findByText('2 h 30');
    expect(screen.queryByText(ASK)).not.toBeInTheDocument();
    expect(UniversityEmailService.getStatus).not.toHaveBeenCalled();
  });
});

describe('universidad', () => {
  it('test_should_save_the_chosen_one_and_say_calico_is_independent', async () => {
    open(STUDENT);
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar universidad' }));
    const select = screen.getByLabelText('Universidad (opcional)');
    expect(select).toHaveAccessibleDescription(/no está afiliada a ninguna/);
    fireEvent.change(select, { target: { value: 'javeriana' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' })); });
    expect(UserService.updateUser).toHaveBeenCalledWith('u1', expect.objectContaining({ university: 'javeriana' }));
  });

  it('test_should_let_them_take_it_out', async () => {
    open({ ...STUDENT, university: 'javeriana' });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil' }));
    fireEvent.change(screen.getByLabelText('Universidad (opcional)'), { target: { value: '' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' })); });
    expect(UserService.updateUser).toHaveBeenCalledWith('u1', expect.objectContaining({ university: null }));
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

describe('cuenta', () => {
  it('test_should_let_an_approved_tutor_change_view_and_add_the_missing_key', async () => {
    open({ ...TUTOR, tutorProfile: { ...TUTOR.tutorProfile, llave: null } }, { role: 'tutor' });
    expect(within(await region('Cuenta')).getByRole('button', { name: 'Cambiar a estudiante' })).toBeInTheDocument();
    fireEvent.click(within(await region('Información personal')).getByRole('button', { name: 'Agregar llave Bre-B' }));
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
