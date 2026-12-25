import { render, screen, waitFor } from '@testing-library/react';
import LandingStats from '@/app/components/Landing/LandingStats';
import { LandingService } from '@/app/services/core/LandingService';

jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({ locale: 'es', t: (key, vars) => `${key}${vars?.count ? ` ${vars.count}` : ''}` }),
}));
jest.mock('@/app/services/core/LandingService', () => ({ LandingService: { getStats: jest.fn() } }));

it('test_should_show_the_real_figures_and_skip_the_empty_ones', async () => {
  LandingService.getStats.mockResolvedValue({ students: 150, tutors: 24, courses: 0, rating: 4.7, reviews: 267 });
  render(<LandingStats />);
  expect(await screen.findByText('150')).toBeInTheDocument();
  expect(screen.getByText('4,7')).toBeInTheDocument();
  expect(screen.getByText('landing.stats.rating 267')).toBeInTheDocument();
  expect(screen.queryByText(/landing\.stats\.courses/)).toBeNull();
});

it('test_should_show_nothing_when_the_figures_do_not_load', async () => {
  LandingService.getStats.mockResolvedValue(null);
  const { container } = render(<LandingStats />);
  await waitFor(() => expect(LandingService.getStats).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
