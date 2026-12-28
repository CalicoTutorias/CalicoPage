import { render, screen } from '@testing-library/react';
import AnimatedLogo from '@/app/components/BrandMotion/AnimatedLogo';
import CalicoCat from '@/app/components/BrandMotion/CalicoCat';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import NotFound from '@/app/not-found';
import routes from '@/routes';

jest.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

it('test_should_announce_the_wait', () => {
  render(<YarnLoader label="Cargando" />);
  expect(screen.getByRole('status')).toHaveTextContent('Cargando');
});

it('test_should_name_the_logo_only_when_it_stands_alone', () => {
  const { rerender } = render(<AnimatedLogo />);
  expect(screen.queryByRole('img')).toBeNull();
  rerender(<AnimatedLogo label="Calico" />);
  expect(screen.getByRole('img', { name: 'Calico' })).toBeInTheDocument();
});

it('test_should_throw_confetti_only_when_celebrating', () => {
  const { container, rerender } = render(<CalicoCat scene="emptyHistory" />);
  expect(container.querySelectorAll('i')).toHaveLength(0);
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  rerender(<CalicoCat scene="success" move="cheer" />);
  expect(container.querySelectorAll('i').length).toBeGreaterThan(0);
});

it('test_should_offer_a_way_back_from_an_unknown_page', () => {
  render(<NotFound />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('notFound.title');
  expect(screen.getByRole('link')).toHaveAttribute('href', routes.LANDING);
});
