/** The page of one of the tutor's courses says which course it is. */
import React from 'react';
import { render, screen } from '@testing-library/react';
import TutorCourseDetail from '@/app/tutor/materias/[id]/page';
import { authFetch } from '@/app/services/authFetch';

const mockT = (key) => key;
jest.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: mockT, formatCurrency: String, formatDate: String }) }));
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'c1' }), useRouter: () => ({}) }));
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => ({ user: {} }) }));
jest.mock('@/app/services/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('@/app/services/core/TutoringSessionService', () => ({
  TutoringSessionService: {
    getTutorSessions: jest.fn().mockResolvedValue([]),
    getTutorDashboardStats: jest.fn().mockResolvedValue(null),
  },
}));

it('test_should_show_the_name_with_its_career_and_code', async () => {
  const course = { id: 'c1', name: 'Estática', code: 'ICYA1116', career: { name: 'Ingeniería Civil' } };
  authFetch.mockResolvedValue({ ok: true, data: { success: true, course: { courseId: 'c1', course } } });
  render(<TutorCourseDetail />);
  expect(await screen.findByRole('heading', { name: 'Estática' })).toBeInTheDocument();
  expect(screen.getByText('Ingeniería Civil · ICYA1116')).toBeInTheDocument();
});
