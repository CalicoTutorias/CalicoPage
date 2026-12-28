/**
 * @jest-environment node
 *
 * GET /api/tutors/[id]/reviews: the days are Bogotá's, and the average is of
 * every review that matches, not of the page.
 */

jest.mock('@/lib/services/review.service', () => ({ getReviewsReceivedPaginated: jest.fn() }));

const reviewService = require('@/lib/services/review.service');
const { GET } = require('@/app/api/tutors/[id]/reviews/route');

const get = (query = '') => GET(new Request(`http://localhost/api/tutors/t1/reviews${query}`), { params: Promise.resolve({ id: 't1' }) });

beforeEach(() => {
  jest.clearAllMocks();
  reviewService.getReviewsReceivedPaginated.mockResolvedValue({ items: [{ id: 'r1' }], total: 3, average: 4.5 });
});

it('test_should_read_the_days_in_bogota_time', async () => {
  const res = await get('?from=2026-11-01&to=2026-12-01&pageSize=1');

  expect(reviewService.getReviewsReceivedPaginated).toHaveBeenCalledWith('t1', expect.objectContaining({
    from: new Date('2026-11-01T05:00:00.000Z'), to: new Date('2026-12-01T05:00:00.000Z'), limit: 1,
  }));
  expect(await res.json()).toMatchObject({ average: 4.5, pagination: { total: 3 } });
});

it('test_should_not_filter_by_date_without_days', async () => {
  await get();

  expect(reviewService.getReviewsReceivedPaginated).toHaveBeenCalledWith('t1', expect.objectContaining({ from: null, to: null }));
});

it('test_should_reject_a_day_that_does_not_exist', async () => {
  const res = await get('?from=2026-02-30');

  expect(res.status).toBe(400);
  expect(reviewService.getReviewsReceivedPaginated).not.toHaveBeenCalled();
});
