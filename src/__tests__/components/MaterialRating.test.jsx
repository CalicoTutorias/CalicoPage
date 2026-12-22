/**
 * MaterialRating (F8.8): the student's stars for all the study material, and the
 * average the tutor and admins see. Saving goes through `onRate`; a failure puts
 * back the previous stars and says so.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MaterialRatingInput, MaterialRatingSummary } from '@/app/components/MaterialRating/MaterialRating';

let mockLocale = 'en';
jest.mock('@/lib/i18n', () => {
  const locales = { en: require('@/lib/i18n/locales/en.json'), es: require('@/lib/i18n/locales/es.json') };
  return {
    useI18n: () => {
      const dict = locales[mockLocale];
      const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), dict) ?? path;
      const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
      return { t, locale: mockLocale };
    },
  };
});

const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');

beforeEach(() => {
  mockLocale = 'en';
});

describe('MaterialRatingInput', () => {
  it('test_should_offer_five_named_stars_inside_a_labelled_group', () => {
    render(<MaterialRatingInput onRate={jest.fn()} />);

    const group = screen.getByRole('group', { name: 'Was this material helpful?' });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      '1 star', '2 stars', '3 stars', '4 stars', '5 stars',
    ]);
    expect(pressed()).toEqual([]);
  });

  it('test_should_start_from_the_saved_rating', () => {
    render(<MaterialRatingInput initialRating={4} onRate={jest.fn()} />);

    expect(pressed().map((b) => b.getAttribute('aria-label'))).toEqual(['4 stars']);
  });

  it('test_should_save_and_thank_and_let_the_student_change_it', async () => {
    const onRate = jest.fn(async (rating) => ({ success: true, rating }));
    render(<MaterialRatingInput onRate={onRate} />);

    fireEvent.click(screen.getByRole('button', { name: '4 stars' }));
    expect(await screen.findByText('Thanks! You can change your rating anytime.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '2 stars' }));
    await waitFor(() => expect(onRate).toHaveBeenLastCalledWith(2));
    await waitFor(() => expect(pressed().map((b) => b.getAttribute('aria-label'))).toEqual(['2 stars']));
    expect(onRate).toHaveBeenCalledTimes(2);
  });

  it('test_should_put_back_the_previous_stars_and_explain_when_saving_fails', async () => {
    const onRate = jest.fn(async () => ({ success: false, error: 'MATERIALS_LOCKED' }));
    render(<MaterialRatingInput initialRating={3} onRate={onRate} />);

    fireEvent.click(screen.getByRole('button', { name: '5 stars' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save your rating. Please try again.");
    expect(pressed().map((b) => b.getAttribute('aria-label'))).toEqual(['3 stars']);
  });

  it('test_should_treat_a_thrown_error_like_a_failed_save', async () => {
    render(<MaterialRatingInput onRate={jest.fn().mockRejectedValue(new Error('offline'))} />);

    fireEvent.click(screen.getByRole('button', { name: '1 star' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(pressed()).toEqual([]);
  });

  it('test_should_ignore_presses_while_a_save_is_on_its_way', async () => {
    let finish;
    const onRate = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    render(<MaterialRatingInput onRate={onRate} />);

    fireEvent.click(screen.getByRole('button', { name: '4 stars' }));
    fireEvent.click(screen.getByRole('button', { name: '1 star' }));
    expect(onRate).toHaveBeenCalledTimes(1);

    finish({ success: true, rating: 4 });
    expect(await screen.findByText('Thanks! You can change your rating anytime.')).toBeInTheDocument();
  });

  it('test_should_speak_spanish', () => {
    mockLocale = 'es';
    render(<MaterialRatingInput onRate={jest.fn()} />);

    expect(screen.getByRole('group', { name: '¿Te sirvió este material?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 estrella' })).toBeInTheDocument();
  });
});

describe('MaterialRatingSummary', () => {
  it('test_should_show_the_average_with_one_decimal_and_how_many_rated', () => {
    render(<MaterialRatingSummary rating={{ average: 4, count: 3 }} />);

    expect(screen.getByText('Material rating: 4.0 out of 5 (3 students)')).toBeInTheDocument();
  });

  it('test_should_use_the_singular_and_the_local_decimal_comma', () => {
    mockLocale = 'es';
    render(<MaterialRatingSummary rating={{ average: 4.5, count: 1 }} />);

    expect(screen.getByText('Calificación del material: 4,5 de 5 (1 estudiante)')).toBeInTheDocument();
  });

  it('test_should_say_there_are_no_ratings_or_hide_when_asked', () => {
    const { rerender, container } = render(<MaterialRatingSummary rating={{ average: null, count: 0 }} />);
    expect(screen.getByText('No ratings for the material yet.')).toBeInTheDocument();

    rerender(<MaterialRatingSummary rating={{ average: null, count: 0 }} hideEmpty />);
    expect(container).toBeEmptyDOMElement();

    rerender(<MaterialRatingSummary rating={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
