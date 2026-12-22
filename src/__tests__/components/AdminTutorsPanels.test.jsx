/**
 * Personas → Reclutamiento y Personas → Solicitudes (materias que pide un tutor).
 */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RecruitmentPanel from '@/app/home/admin/users/_components/RecruitmentPanel';
import CourseRequestsPanel from '@/app/home/admin/users/_components/CourseRequestsPanel';
import { AdminService } from '@/app/services/core/AdminService';

const en = require('@/lib/i18n/locales/en.json');
const r = en.admin.tutors.recruitment;
const cr = en.admin.courses.courseRequests;

jest.mock('@/app/services/core/AdminService', () => {
  const AdminService = {
    getRecruitmentDemand: jest.fn(),
    sendCourseRecruitInvites: jest.fn(),
    listPendingCourseRequests: jest.fn(),
    setTutorCourseStatus: jest.fn(),
  };
  return { __esModule: true, AdminService, default: AdminService };
});
// El detalle de suscripciones tiene su propio fetch; aquí no interesa.
jest.mock('@/app/home/admin/users/_components/CourseNotifySubscriptions', () => () => null);

const demandRow = (over) => ({
  courseId: 'c', courseCode: 'X', courseName: 'X', waiting: 1, oldestAt: '2026-11-01T00:00:00.000Z',
  approvedTutors: 0, pendingRequests: 0, listedTutors: 0, needsTutor: true, ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('RecruitmentPanel', () => {
  it('labels each course by what is missing: a tutor, availability, or nothing', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [
        demandRow({ courseId: 'a', courseCode: 'MATE1203', waiting: 5, pendingRequests: 1 }),
        demandRow({ courseId: 'b', courseCode: 'FISI1018', waiting: 2, approvedTutors: 1 }),
        demandRow({ courseId: 'c', courseCode: 'ISIS1221', listedTutors: 1, approvedTutors: 1, needsTutor: false }),
      ],
    });
    render(<RecruitmentPanel />);

    const row = (code) => screen.getByText(code).closest('tr');
    await screen.findByText('MATE1203');
    expect(within(row('MATE1203')).getByText(r.state.needsTutor)).toBeInTheDocument();
    expect(within(row('FISI1018')).getByText(r.state.noAvailability)).toBeInTheDocument();
    expect(within(row('ISIS1221')).getByText(r.state.covered)).toBeInTheDocument();
    expect(screen.getByText('2 courses without a visible tutor · 7 students waiting')).toBeInTheDocument();

    expect(within(row('MATE1203')).getByRole('link', { name: '1 to review' }))
      .toHaveAttribute('href', '/home/admin/users?tab=requests');
  });

  it('uses the singular for one course and one student', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [demandRow({ courseId: 'a', courseCode: 'MATE1203', waiting: 1 })],
    });
    render(<RecruitmentPanel />);
    await screen.findByText('MATE1203');
    expect(screen.getByText('1 course without a visible tutor · 1 student waiting')).toBeInTheDocument();
  });

  it('says all caught up when nobody is waiting', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({ success: true, items: [] });
    render(<RecruitmentPanel />);
    expect(await screen.findByText(r.empty)).toBeInTheDocument();
  });
});

// F9.2: "Avisar a tutores" en cada materia sin tutor visible.
describe('RecruitmentPanel — notify tutors', () => {
  const rc = r.recruit;
  const fill = (str, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), str);
  const row = (code) => screen.getByText(code).closest('tr');

  it('offers the button only where tutors can be notified, and says why not elsewhere', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [
        demandRow({ courseId: 'a', courseCode: 'MATE1203', recruitableTutors: 4 }),
        demandRow({ courseId: 'b', courseCode: 'FISI1018', recruitableTutors: 1 }),
        demandRow({ courseId: 'c', courseCode: 'QUIM1101', recruitableTutors: 0, lastInvitedAt: null }),
        demandRow({ courseId: 'd', courseCode: 'IBIO1105', recruitableTutors: 0, lastInvitedAt: '2026-12-20T15:00:00.000Z' }),
        demandRow({ courseId: 'e', courseCode: 'ISIS1221', listedTutors: 1, needsTutor: false, recruitableTutors: 0 }),
      ],
    });
    render(<RecruitmentPanel />);
    await screen.findByText('MATE1203');

    expect(within(row('MATE1203')).getByRole('button', { name: fill(rc.button_other, { count: 4 }) })).toBeInTheDocument();
    expect(within(row('FISI1018')).getByRole('button', { name: fill(rc.button_one, { count: 1 }) })).toBeInTheDocument();
    expect(within(row('QUIM1101')).getByText(rc.nobody)).toBeInTheDocument();
    expect(within(row('IBIO1105')).getByText(rc.allInvited)).toBeInTheDocument();
    expect(within(row('IBIO1105')).getByText(/^Last notice:/)).toBeInTheDocument();
    expect(within(row('ISIS1221')).queryByRole('button')).toBeNull();
  });

  it('says how many have to wait until tomorrow because of the daily limit', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [
        demandRow({ courseId: 'a', courseCode: 'MATE1203', recruitableTutors: 2, recruitableTomorrow: 1 }),
        demandRow({ courseId: 'b', courseCode: 'FISI1018', recruitableTutors: 0, recruitableTomorrow: 3, lastInvitedAt: null }),
      ],
    });
    render(<RecruitmentPanel />);
    await screen.findByText('MATE1203');

    expect(within(row('MATE1203')).getByRole('button', { name: fill(rc.button_other, { count: 2 }) })).toBeInTheDocument();
    expect(within(row('MATE1203')).getByText(fill(rc.tomorrow_one, { count: 1 }))).toBeInTheDocument();
    expect(within(row('FISI1018')).queryByRole('button')).toBeNull();
    expect(within(row('FISI1018')).getByText(fill(rc.tomorrow_other, { count: 3 }))).toBeInTheDocument();
    expect(within(row('FISI1018')).queryByText(rc.nobody)).toBeNull();
  });

  it('asks before sending, sends for that course, shows the result and reloads the board', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [demandRow({ courseId: 'a', courseCode: 'MATE1203', courseName: 'Cálculo', waiting: 3, recruitableTutors: 4 })],
    });
    AdminService.sendCourseRecruitInvites.mockResolvedValue({
      ok: true, status: 200, success: true,
      course: { id: 'a', code: 'MATE1203', name: 'Cálculo' },
      waiting: 3, sent: [{}, {}, {}], failed: [], skipped: [{}],
    });
    render(<RecruitmentPanel />);
    fireEvent.click(await screen.findByRole('button', { name: fill(rc.button_other, { count: 4 }) }));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(fill(rc.confirmTitle, { code: 'MATE1203' }))).toBeInTheDocument();
    expect(within(dialog).getByText(fill(rc.confirmBody_other, { count: 4, course: 'Cálculo' }))).toBeInTheDocument();
    expect(AdminService.sendCourseRecruitInvites).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: rc.confirm }));

    expect(await screen.findByText(fill(rc.result, { code: 'MATE1203', sent: 3, skipped: 1, failed: 0 }))).toBeInTheDocument();
    expect(AdminService.sendCourseRecruitInvites).toHaveBeenCalledWith('a');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(AdminService.getRecruitmentDemand).toHaveBeenCalledTimes(2));
  });

  it('paints the result as an error when some emails bounced', async () => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [demandRow({ courseId: 'a', courseCode: 'MATE1203', recruitableTutors: 3 })],
    });
    AdminService.sendCourseRecruitInvites.mockResolvedValue({
      ok: true, status: 200, success: true,
      course: { id: 'a', code: 'MATE1203', name: 'X' }, waiting: 1, sent: [{}], failed: [{}, {}], skipped: [],
    });
    render(<RecruitmentPanel />);
    fireEvent.click(await screen.findByRole('button', { name: fill(rc.button_other, { count: 3 }) }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: rc.confirm }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(fill(rc.result, { code: 'MATE1203', sent: 1, skipped: 0, failed: 2 }));
    expect(status.className).toContain('--calico-danger');
  });

  it.each([
    [{ status: 503, error: 'template' }, 'errorTemplate'],
    [{ status: 409, error: 'COURSE_HAS_TUTOR' }, 'errorCovered'],
    [{ status: 409, error: 'NO_WAITING_STUDENTS' }, 'errorNoWaiting'],
  ])('keeps the dialog open with a clear message on %o', async (res, key) => {
    AdminService.getRecruitmentDemand.mockResolvedValue({
      success: true,
      items: [demandRow({ courseId: 'a', courseCode: 'MATE1203', recruitableTutors: 2 })],
    });
    AdminService.sendCourseRecruitInvites.mockResolvedValue({ ok: false, success: false, ...res });
    render(<RecruitmentPanel />);
    fireEvent.click(await screen.findByRole('button', { name: fill(rc.button_other, { count: 2 }) }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: rc.confirm }));

    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent(rc[key]);
  });
});

describe('CourseRequestsPanel', () => {
  const REQ = {
    tutorId: 't1', tutorName: 'Laura', tutorEmail: 'laura@uniandes.edu.co', tutorActive: true,
    courseId: 'c1', courseCode: 'MATE1203', courseName: 'Cálculo Diferencial',
    experience: 'Monitora 2 semestres', workSampleUrl: null, waitingStudents: 4, courseNeedsTutor: true,
  };

  it('approves a request through the audited endpoint and removes it from the list', async () => {
    AdminService.listPendingCourseRequests.mockResolvedValue({ success: true, requests: [REQ] });
    AdminService.setTutorCourseStatus.mockResolvedValue({ success: true });
    render(<CourseRequestsPanel />);

    expect(await screen.findByText('4 students waiting')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: cr.approve }));

    await waitFor(() => expect(AdminService.setTutorCourseStatus).toHaveBeenCalledWith('t1', 'c1', 'Approved'));
    expect(await screen.findByText('MATE1203 approved for Laura.')).toBeInTheDocument();
    expect(screen.queryByText('Cálculo Diferencial')).not.toBeInTheDocument();
  });

  it('keeps the request and shows an error when saving fails', async () => {
    AdminService.listPendingCourseRequests.mockResolvedValue({ success: true, requests: [REQ] });
    AdminService.setTutorCourseStatus.mockResolvedValue({ success: false });
    render(<CourseRequestsPanel />);

    fireEvent.click(await screen.findByRole('button', { name: cr.reject }));
    expect(await screen.findByText(cr.errors.decide)).toBeInTheDocument();
    expect(screen.getByText('Cálculo Diferencial')).toBeInTheDocument();
  });
});
