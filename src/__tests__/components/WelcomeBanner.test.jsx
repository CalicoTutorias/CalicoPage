import { render, screen } from '@testing-library/react';
import WelcomeBanner from '@/app/components/Welcome/Welcome';
import routes from '@/routes';

jest.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (key, vars) => (vars?.name ? `Hola, ${vars.name}` : key) }) }));

it('test_should_greet_a_student_by_first_name_with_the_booking_button', () => {
  render(<WelcomeBanner usuario="Ana María Pérez" />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Hola, Ana$/);
  expect(screen.getByRole('link', { name: 'studentHome.bookSession' })).toHaveAttribute('href', routes.SEARCH_TUTORS);
});

it('test_should_greet_a_tutor_without_the_booking_button', () => {
  render(<WelcomeBanner usuario="Luis" isTutor />);
  expect(screen.getByText('welcome.tutorSubtitle')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
});

it('test_should_greet_without_a_name_when_there_is_none', () => {
  render(<WelcomeBanner usuario="" />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('welcome.greeting');
});
