/** The tutor application (plan F9.5): grades always, a video only for the hardest courses. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ApplyTutorPage from '@/app/home/apply-tutor/page';
import { TutorApplicationService } from '@/app/services/core/TutorApplicationService';

const mockT = (key) => key;
let mockUser; // what the session says
const USER = { isLoggedIn: true, phone: '+57 300 123 4567' };
const mockRefresh = jest.fn();
jest.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: mockT }) }));
const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: mockUser, refreshUserData: mockRefresh }) }));
jest.mock('@/app/services/core/TutorApplicationService', () => ({ TutorApplicationService: { uploadGrades: jest.fn(), submit: jest.fn() } }));

const EASY = { id: 'easy', name: 'Precálculo', complexity: 'Introductory' };
const HARD = { id: 'hard', name: 'Análisis real', complexity: 'Challenging' };
const pdf = (type = 'application/pdf') => new File(['x'], 'notas.pdf', { type });
const NS = 'profile.applyTutor';
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
const attach = (file) => fireEvent.change(screen.getByLabelText(`${NS}.grades.label`), { target: { files: [file] } });
const video = () => screen.queryByLabelText(`${NS}.video.label`);

async function open(...picked) {
  render(<ApplyTutorPage />);
  expect(screen.getByText(`${NS}.need.title`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /quiero aplicar/ }));
  for (const c of picked) fireEvent.click(await screen.findByRole('button', { name: c.name }));
  fireEvent.change(screen.getByLabelText('¿Por qué quieres ser tutor?'), { target: { value: 'Me gusta mucho enseñar a otros.' } });
  fireEvent.change(screen.getByLabelText('Llave de pago'), { target: { value: '@sim' } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = USER;
  mockRefresh.mockImplementation(async () => { mockUser = { ...USER, tutorApplicationStatus: 'Pending' }; });
  global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ success: true, courses: [EASY, HARD] }) });
  TutorApplicationService.uploadGrades.mockResolvedValue({ success: true, s3Key: 'tutor-grades/u/k.pdf' });
  TutorApplicationService.submit.mockResolvedValue({ success: true });
});

it('an easy course asks for no video; without grades nothing is sent', async () => {
  await open(EASY);
  expect(video()).toBeNull();
  send();
  expect(screen.getByText(`${NS}.errors.GRADES_REQUIRED`)).toBeInTheDocument();
  attach(pdf('text/plain'));
  send();
  expect(screen.getByText(`${NS}.errors.GRADES_INVALID_TYPE`)).toBeInTheDocument();
  expect(TutorApplicationService.uploadGrades).not.toHaveBeenCalled();
});

it('a hard course needs the video link, and everything reaches the service', async () => {
  await open(EASY, HARD);
  attach(pdf());
  send();
  expect(screen.getByText(`${NS}.errors.VIDEO_REQUIRED`)).toBeInTheDocument();
  expect(TutorApplicationService.submit).not.toHaveBeenCalled();

  fireEvent.change(video(), { target: { value: ' https://youtu.be/x ' } });
  fireEvent.change(screen.getByLabelText(`${NS}.monitoring.label`), { target: { value: 'Cálculo, 2026-1' } });
  expect(screen.queryByText('Revisa los campos marcados arriba antes de enviar.')).toBeNull();
  send();
  expect(await screen.findByText('¡Solicitud enviada!')).toBeInTheDocument();
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(mockRouter.replace).not.toHaveBeenCalled(); // the confirmation stays
  expect(TutorApplicationService.submit).toHaveBeenCalledWith(expect.objectContaining({
    gradesS3Key: 'tutor-grades/u/k.pdf', monitoringExperience: 'Cálculo, 2026-1',
    courses: [{ courseId: 'easy', experience: '' }, { courseId: 'hard', experience: '', workSampleUrl: 'https://youtu.be/x' }],
  }));
});

it('a failed upload is explained; a retry after a failed send does not upload again', async () => {
  await open(EASY);
  attach(pdf());
  TutorApplicationService.uploadGrades.mockResolvedValueOnce({ success: false, code: 'GRADES_UPLOAD_FAILED' });
  send();
  expect(await screen.findByText(`${NS}.errors.GRADES_UPLOAD_FAILED`)).toBeInTheDocument();
  expect(TutorApplicationService.submit).not.toHaveBeenCalled();

  TutorApplicationService.submit.mockResolvedValueOnce({ success: false, error: 'Falló' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeEnabled());
  send();
  expect(await screen.findByText('Falló')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeEnabled());
  send();
  expect(await screen.findByText('¡Solicitud enviada!')).toBeInTheDocument();
  expect(TutorApplicationService.uploadGrades).toHaveBeenCalledTimes(2);
});

it('two courses with the same name are told apart by their career and code', async () => {
  global.fetch.mockResolvedValue({ json: async () => ({ success: true, courses: [
    { id: 'civil', name: 'Estática', code: 'ICYA1116', career: { name: 'Ingeniería Civil' } },
    { id: 'mecanica', name: 'Estática', code: 'IMEC1543', career: { name: 'Ingeniería Mecánica' } },
  ] }) });
  render(<ApplyTutorPage />);
  fireEvent.click(screen.getByRole('button', { name: /quiero aplicar/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Estática.*Ingeniería Mecánica · IMEC1543/ }));
  expect(screen.getByRole('button', { name: /Estática.*Ingeniería Civil · ICYA1116/ })).toBeInTheDocument();
  expect(screen.getByLabelText(/^Estática \(Ingeniería Mecánica · IMEC1543\)/)).toBeInTheDocument();
});
