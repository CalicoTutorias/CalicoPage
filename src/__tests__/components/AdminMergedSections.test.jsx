/**
 * Las secciones que se unieron en el admin (14 → 9 entradas): cada página
 * muestra sus sub-pestañas y abre la que pide `?tab=`, que es a donde llevan
 * las redirecciones de las rutas viejas (next.config.mjs).
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

const en = require('@/lib/i18n/locales/en.json');

let search = '';
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: jest.fn() }),
  usePathname: () => '/home/admin/x',
  useParams: () => ({ userId: 'u-1' }),
}));

// Each view fetches on its own; here only which one is on screen matters.
const mockStub = (name) => {
  const Stub = () => <div data-testid={name} />;
  Stub.displayName = `Stub(${name})`;
  return Stub;
};
jest.mock('@/app/home/admin/_components/metrics/MetricsSummary', () => mockStub('metrics-summary'));
jest.mock('@/app/home/admin/_components/metrics/GrowthView', () => mockStub('metrics-growth'));
jest.mock('@/app/home/admin/marketing/_components/PostsView', () => mockStub('posts'));
jest.mock('@/app/home/admin/marketing/_components/CouponsView', () => mockStub('coupons'));
jest.mock('@/app/home/admin/marketing/_components/NewsView', () => mockStub('news'));
jest.mock('@/app/home/admin/users/_components/UsersDirectory', () => mockStub('directory'));
jest.mock('@/app/home/admin/users/_components/TutorsList', () => {
  const TutorsList = ({ mode }) => <div data-testid={`tutors-${mode}`} />;
  return TutorsList;
});
jest.mock('@/app/home/admin/users/_components/CourseRequestsPanel', () => mockStub('course-requests'));
jest.mock('@/app/home/admin/users/_components/RecruitmentPanel', () => mockStub('recruitment'));
jest.mock('@/app/home/admin/users/_components/TutorFollowUpPanel', () => mockStub('follow-up'));
jest.mock('@/app/home/admin/users/_components/TutorManagement', () => mockStub('tutor-management'));
jest.mock('@/app/home/admin/_components/UserActivityChart', () => mockStub('activity-chart'));
jest.mock('@/app/services/core/AdminService', () => {
  const AdminService = {
    getUserProfile: jest.fn(),
    getSemesterStatus: jest.fn(async () => ({ success: true, last: null, hours: { tutors: 0, blocks: 0 }, total: 0, pending: [] })),
  };
  return { __esModule: true, AdminService, default: AdminService };
});

const { AdminService } = require('@/app/services/core/AdminService');
const MetricsPage = require('@/app/home/admin/dashboard/page').default;
const MarketingPage = require('@/app/home/admin/marketing/page').default;
const PeoplePage = require('@/app/home/admin/users/page').default;
const PersonPage = require('@/app/home/admin/users/[userId]/page').default;

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
});

describe('Métricas', () => {
  it('opens the summary by default and the former Crecimiento page on ?tab=growth', () => {
    const { unmount } = render(<MetricsPage />);
    expect(screen.getByTestId('metrics-summary')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: en.admin.metrics.tabs.growth })).toBeInTheDocument();
    unmount();

    search = 'tab=growth';
    render(<MetricsPage />);
    expect(screen.getByTestId('metrics-growth')).toBeInTheDocument();
  });
});

describe('Marketing', () => {
  it('holds social posts, coupons and news as tabs', () => {
    render(<MarketingPage />);
    expect(screen.getByTestId('posts')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: en.admin.marketing.tabs.coupons }));
    expect(screen.getByTestId('coupons')).toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith('/home/admin/x?tab=coupons', { scroll: false });

    fireEvent.click(screen.getByRole('tab', { name: en.admin.marketing.tabs.news }));
    expect(screen.getByTestId('news')).toBeInTheDocument();
  });
});

describe('Personas', () => {
  it('opens the directory, and lists active or suspended tutors in its Tutors tab', () => {
    render(<PeoplePage />);
    expect(screen.getByTestId('directory')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: en.admin.people.tabs.tutors }));
    expect(screen.getByTestId('tutors-active')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.admin.tutors.tabs.suspended }));
    expect(screen.getByTestId('tutors-suspended')).toBeInTheDocument();
  });

  it('gathers what waits for a decision in Requests: applications and course requests', () => {
    search = 'tab=requests';
    render(<PeoplePage />);
    expect(screen.getByTestId('tutors-pending')).toBeInTheDocument();
    expect(screen.getByTestId('course-requests')).toBeInTheDocument();
  });

  it('keeps recruitment (Avísame) one tab away', () => {
    search = 'tab=recruitment';
    render(<PeoplePage />);
    expect(screen.getByTestId('recruitment')).toBeInTheDocument();
  });

  it('has the tutor follow-up as its own tab (plan F9.1)', () => {
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('tab', { name: en.admin.people.tabs.followup }));
    expect(screen.getByTestId('follow-up')).toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith('/home/admin/x?tab=followup', { scroll: false });
  });
});

describe('la ficha de una persona', () => {
  const profile = (over = {}) => ({
    success: true,
    user: {
      id: 'u-1', name: 'Andrés Pereira', email: 'andres@example.com', role: 'STUDENT', isActive: true,
      isTutorApproved: false, isEmailVerified: true, createdAt: '2026-08-01T00:00:00.000Z', studentRatingCount: 0,
      tutorProfile: null, ...over.user,
    },
    tutorCourses: [],
    tutorApplicationStatus: null,
    sessionsAsTutor: [], sessionsAsStudent: [], studentReviewsReceived: [], studentReviewCourses: [], tutorReviewsReceived: [],
    activitySeries: [],
    stats: {
      asTutor: { total: 0, completed: 0, upcoming: 0, canceled: 0, distinctStudents: 0, distinctCourses: 0, earned: 0, earnedPending: 0, paidOut: 0, reviewsReceived: 0 },
      asStudent: { total: 0, completed: 0, upcoming: 0, canceled: 0, distinctTutors: 0, distinctCourses: 0, spent: 0, discounts: 0 },
    },
    ...over.root,
  });

  it('has no tutor tab for someone who never applied', async () => {
    AdminService.getUserProfile.mockResolvedValue(profile());
    render(<PersonPage />);
    expect(await screen.findByText('Andrés Pereira')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: en.admin.users.detail.tabs.tutor })).not.toBeInTheDocument();
    expect(screen.getByTestId('activity-chart')).toBeInTheDocument();
  });

  it('opens the tutor management in the same ficha for a tutor (?tab=tutor)', async () => {
    search = 'tab=tutor';
    AdminService.getUserProfile.mockResolvedValue(profile({ user: { isTutorApproved: true } }));
    render(<PersonPage />);
    expect(await screen.findByTestId('tutor-management')).toBeInTheDocument();
    expect(screen.getByText('Andrés Pereira')).toBeInTheDocument();
    expect(screen.queryByTestId('activity-chart')).not.toBeInTheDocument();
  });

  it('flags a pending application and offers the tutor tab to review it', async () => {
    AdminService.getUserProfile.mockResolvedValue(profile({ root: { tutorApplicationStatus: 'Pending' } }));
    render(<PersonPage />);
    expect(await screen.findByText(en.admin.users.badge.applicationPending)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: en.admin.users.detail.tabs.tutor })).toBeInTheDocument();
  });
});
