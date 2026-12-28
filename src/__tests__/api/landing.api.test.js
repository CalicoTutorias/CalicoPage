/**
 * @jest-environment node
 *
 * The public figures and the example hour of the landing.
 */

import { GET as getStats } from '@/app/api/landing/stats/route';
import { GET as getExample } from '@/app/api/landing/example/route';
import * as academicService from '@/lib/services/academic.service';
import { getCourseAvailability } from '@/lib/services/course-availability.service';
import prisma from '@/lib/prisma';

jest.mock('@/lib/services/academic.service', () => ({ getAllCourses: jest.fn() }));
jest.mock('@/lib/services/course-availability.service', () => ({ getCourseAvailability: jest.fn() }));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { $queryRaw: jest.fn(), review: { aggregate: jest.fn() }, user: { count: jest.fn() } },
}));

const course = (id, availableTutorCount, code = `MATE${id}`) => ({
  id, code, name: `Materia ${id}`, availableTutorCount, basePrice: '45000', career: { id: 'x', code: 'MATE', name: 'Matemáticas' },
});
const tutor = (id, overrides = {}) => ({
  id, name: 'Laura Gómez Ruiz', profilePictureUrl: 'https://x/foto.png', rating: 4.8, reviewCount: 12,
  overallRating: 4.5, overallReviewCount: 30, bio: 'Privada para la portada', pricePerHour: 45000, acceptsPackages: true, ...overrides,
});
const slot = (startTimestamp, ...tutorIds) => ({
  startTimestamp, options: tutorIds.map((tutorId) => ({ tutorId, durations: [60, 90] })),
});
const NOTHING = { tutors: [], slots: [] };

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

describe('GET /api/landing/example', () => {
  it('test_should_return_only_the_public_fields_of_a_real_hour', async () => {
    academicService.getAllCourses.mockResolvedValue([course('1', 1), course('2', 5)]);
    getCourseAvailability.mockResolvedValue({
      tutors: [tutor('t1'), tutor('t2', { name: 'Beto Pérez' })],
      slots: [slot('2026-12-30T13:00:00.000Z', 't2'), slot('2026-12-30T14:00:00.000Z', 't1', 't2')],
    });

    const res = await getExample();

    // The whole body: a new field here has to be a decision.
    expect(await res.json()).toEqual({
      success: true,
      example: {
        course: { id: '2', name: 'Materia 2', code: 'MATE2', career: { name: 'Matemáticas' } },
        tutor: { firstName: 'Laura', photoUrl: 'https://x/foto.png', rating: 4.8, reviewCount: 12 },
        startTimestamp: '2026-12-30T14:00:00.000Z',
        durationMinutes: 60,
        price: 45000,
      },
    });
    expect(Number(res.headers.get('Cache-Control').match(/s-maxage=(\d+)/)[1])).toBeGreaterThanOrEqual(900);
  });

  it('test_should_try_the_next_course_and_use_the_reviews_of_the_others', async () => {
    academicService.getAllCourses.mockResolvedValue([course('1', 9), course('2', 5)]);
    getCourseAvailability
      .mockResolvedValueOnce({ tutors: [tutor('t1')], slots: [] })
      .mockResolvedValueOnce({ tutors: [tutor('t1', { rating: 0, reviewCount: 0 })], slots: [slot('2026-12-30T14:00:00.000Z', 't1')] });

    const { example } = await (await getExample()).json();
    expect(example.course.id).toBe('2');
    expect(example.tutor).toMatchObject({ rating: 4.5, reviewCount: 30 });
  });

  it('test_should_return_null_without_free_hours_and_stop_looking', async () => {
    academicService.getAllCourses.mockResolvedValue([...Array(8)].map((_, i) => course(String(i), 1)));
    getCourseAvailability.mockResolvedValue(NOTHING);
    expect(await (await getExample()).json()).toEqual({ success: true, example: null });
    expect(getCourseAvailability).toHaveBeenCalledTimes(3);
  });

  it('test_should_never_use_a_test_course_nor_one_without_tutors', async () => {
    academicService.getAllCourses.mockResolvedValue([course('1', 9, 'TEST123'), course('2', 0)]);
    expect((await (await getExample()).json()).example).toBeNull();
    expect(getCourseAvailability).not.toHaveBeenCalled();
  });

  it('test_should_answer_500_without_details_nor_cache_when_it_fails', async () => {
    academicService.getAllCourses.mockRejectedValue(new Error('db password'));
    const res = await getExample();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('db password');
    expect(res.headers.get('Cache-Control')).toBeNull();
  });
});

describe('GET /api/landing/stats', () => {
  it('test_should_count_held_sessions_without_the_test_course_and_floor_the_average', async () => {
    prisma.user.count.mockResolvedValue(24);
    prisma.$queryRaw.mockResolvedValue([{ total: 47 }]);
    prisma.review.aggregate.mockResolvedValue({ _avg: { rating: 4.79 }, _count: { rating: 28 } });

    expect(await (await getStats()).json()).toEqual({
      success: true, stats: { tutors: 24, sessions: 47, rating: 4.7, reviews: 28 },
    });
    const [strings, ...fragments] = prisma.$queryRaw.mock.calls[0];
    const sql = strings.join('') + fragments.map((f) => f.sql).join(' ');
    expect(sql).toMatch(/end_timestamp < NOW\(\)/);
    expect(fragments.flatMap((f) => f.values)).toContain('TEST123');
  });
});
