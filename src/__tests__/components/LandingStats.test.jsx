import { render, screen, waitFor } from '@testing-library/react';
import LandingStats from '@/app/components/Landing/LandingStats';
import { LandingService } from '@/app/services/core/LandingService';
import { floorRating, landingFigures } from '@/shared/marketing/landing-figures';

jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({ locale: 'es', t: (key, vars) => `${key}${vars?.count ? ` ${vars.count}` : ''}` }),
}));
jest.mock('@/app/services/core/LandingService', () => ({ LandingService: { getStats: jest.fn() } }));

it('test_should_show_the_figures_rounded_down', async () => {
  LandingService.getStats.mockResolvedValue({ tutors: 24, sessions: 47, rating: 4.7, reviews: 267 });
  render(<LandingStats />);
  expect(await screen.findByText('40+')).toBeInTheDocument();
  expect(screen.getByText('20+')).toBeInTheDocument();
  expect(screen.getByText('4,7')).toBeInTheDocument();
  expect(screen.getByText('landing.stats.rating 267')).toBeInTheDocument();
});

it.each([
  ['below the minimums', { tutors: 9, sessions: 19, rating: 5, reviews: 9 }],
  ['when they do not load', null],
])('test_should_show_nothing_%s', async (_, stats) => {
  LandingService.getStats.mockResolvedValue(stats);
  const { container } = render(<LandingStats />);
  await waitFor(() => expect(LandingService.getStats).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it('test_should_keep_only_the_figures_that_reach_their_minimum', () => {
  expect(landingFigures({ tutors: 10, sessions: 19, rating: 5, reviews: 9 })).toEqual([{ key: 'tutors', value: 10 }]);
  expect(landingFigures({ tutors: 9, sessions: 20, rating: 4.66, reviews: 10 })).toEqual([
    { key: 'rating', value: 4.6 }, { key: 'sessions', value: 20 },
  ]);
});

it('test_should_never_round_the_average_up_nor_lose_a_tenth', () => {
  expect(floorRating(4.99)).toBe(4.9);
  for (let tenth = 10; tenth <= 50; tenth += 1) expect(floorRating(tenth / 10)).toBe(tenth / 10);
});
