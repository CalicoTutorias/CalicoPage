/**
 * @jest-environment node
 *
 * A course's joint availability (plan F8.6): who can teach it at each hour,
 * with the real slot rules (buildManualSessionSlots) and the student's limits.
 */

import { getCourseAvailability } from '@/lib/services/course-availability.service';
import * as userService from '@/lib/services/user.service';
import * as availabilityRepository from '@/lib/repositories/availability.repository';
import * as sessionRepository from '@/lib/repositories/session.repository';

jest.mock('@/lib/services/user.service', () => ({ getTutorsByCourse: jest.fn() }));
jest.mock('@/lib/repositories/user.repository', () => ({
  findUniversity: jest.fn().mockResolvedValue(null),
  findIdsInUniversity: jest.fn(),
}));
jest.mock('@/lib/repositories/availability.repository', () => ({
  findAvailabilityByUserIds: jest.fn(),
  findSchedulesByUserIds: jest.fn(),
}));
jest.mock('@/lib/repositories/session.repository', () => ({
  findActiveTimesByTutorsInRange: jest.fn(),
}));

// Monday 2026-11-02, 02:00 in Bogotá (UTC-5): the 6 h notice ends at 08:00.
const NOW = new Date('2026-11-02T07:00:00.000Z');
const MONDAY = 1;
const COURSE = 'course-1';

const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00.000Z`);

function mondayBlock(userId, start, end) {
  return {
    id: `${userId}-${start}`,
    userId,
    dayOfWeek: MONDAY,
    startTime: time(start),
    endTime: time(end),
    recurring: false,
    specificDate: new Date('2026-11-02T00:00:00.000Z'),
    source: 'manual',
  };
}

function tutor(id, name, subjectRating = 0, subjectReviewCount = 0, pricePerHour = null, profile = {}) {
  const tutorCourses = [
    { courseId: 'other', pricePerHour: '99000', course: { basePrice: '99000' } },
    { courseId: COURSE, pricePerHour, course: { basePrice: '45000' } },
  ];
  return { id, name, profilePictureUrl: null, subjectRating, subjectReviewCount, tutorProfile: { bio: null, review: 0, numReview: 0, experienceYears: 3, tutorCourses, ...profile } };
}

function arrange({ tutors, blocks = [], schedules = [], sessions = [] }) {
  userService.getTutorsByCourse.mockResolvedValue({ success: true, tutors, count: tutors.length });
  availabilityRepository.findAvailabilityByUserIds.mockResolvedValue(blocks);
  availabilityRepository.findSchedulesByUserIds.mockResolvedValue(schedules);
  sessionRepository.findActiveTimesByTutorsInRange.mockResolvedValue(sessions);
}

const at = (hhmm) => new Date(`2026-11-02T${hhmm}:00.000-05:00`).toISOString();

beforeEach(() => jest.clearAllMocks());

describe('getCourseAvailability', () => {
  it('test_should_list_each_hour_with_the_tutors_who_can_teach_it', async () => {
    arrange({
      tutors: [tutor('ana', 'Ana', 4.8, 12, '50000', { bio: ' Explico con ejemplos. ', review: '4.7', numReview: 20 }), tutor('beto', 'Beto')],
      blocks: [mondayBlock('ana', '10:00', '12:00'), mondayBlock('beto', '11:00', '13:00')],
      schedules: [{ userId: 'beto', timezone: 'America/Bogota', acceptsPackages: false }],
    });

    const { tutors, slots } = await getCourseAvailability(COURSE, { now: NOW });

    expect(tutors).toEqual([
      { id: 'ana', name: 'Ana', profilePictureUrl: null, rating: 4.8, reviewCount: 12, overallRating: 4.7, overallReviewCount: 20, bio: 'Explico con ejemplos.', pricePerHour: 50000, acceptsPackages: true, sameUniversity: false },
      { id: 'beto', name: 'Beto', profilePictureUrl: null, rating: 0, reviewCount: 0, overallRating: 0, overallReviewCount: 0, bio: null, pricePerHour: 45000, acceptsPackages: false, sameUniversity: false },
    ]);
    // Monday only: the blocks are one-time.
    expect(slots).toEqual([
      { startTimestamp: at('10:00'), options: [{ tutorId: 'ana', durations: [60, 90, 120] }] },
      {
        startTimestamp: at('11:00'),
        options: [{ tutorId: 'ana', durations: [60] }, { tutorId: 'beto', durations: [60, 90, 120] }],
      },
      { startTimestamp: at('12:00'), options: [{ tutorId: 'beto', durations: [60] }] },
    ]);
    expect(userService.getTutorsByCourse).toHaveBeenCalledWith(COURSE, expect.any(Number));
  });

  it('test_should_order_tutors_by_rating_then_reviews_then_name_in_every_hour', async () => {
    arrange({
      tutors: [tutor('caro', 'Caro', 4.5, 2), tutor('beto', 'Beto', 4.5, 9), tutor('ana', 'Ana'), tutor('dani', 'Dani', 5, 1)],
      blocks: ['caro', 'beto', 'ana', 'dani'].map((id) => mondayBlock(id, '10:00', '11:00')),
    });

    const { tutors, slots } = await getCourseAvailability(COURSE, { now: NOW });

    expect(tutors.map((t) => t.id)).toEqual(['dani', 'beto', 'caro', 'ana']);
    expect(slots[0].options.map((o) => o.tutorId)).toEqual(['dani', 'beto', 'caro', 'ana']);
  });

  it('test_should_not_put_a_single_five_star_review_above_many_good_ones', async () => {
    arrange({ tutors: [tutor('uno', 'Uno', 5, 1), tutor('treinta', 'Treinta', 4.8, 31)] });

    const { tutors } = await getCourseAvailability(COURSE, { now: NOW });

    expect(tutors.map((t) => t.id)).toEqual(['treinta', 'uno']);
  });

  it('test_should_order_by_reviews_in_the_course_then_elsewhere_then_none', async () => {
    arrange({
      tutors: [
        tutor('nuevo', 'Ana'),
        tutor('otras', 'Beto', 0, 0, null, { review: 4.9, numReview: 40 }),
        tutor('aqui', 'Caro', 4, 3, null, { review: 4, numReview: 3 }),
      ],
    });

    const { tutors } = await getCourseAvailability(COURSE, { now: NOW });

    expect(tutors.map((t) => t.id)).toEqual(['aqui', 'otras', 'nuevo']);
  });

  it('test_should_offer_only_the_durations_each_tutor_accepts', async () => {
    arrange({
      tutors: [tutor('ana', 'Ana')],
      blocks: [mondayBlock('ana', '10:00', '13:00')],
      schedules: [{ userId: 'ana', timezone: 'America/Bogota', maxSessionMinutes: 60 }],
    });

    const { slots } = await getCourseAvailability(COURSE, { now: NOW });

    expect(slots.map((s) => s.options[0].durations)).toEqual([[60], [60], [60]]);
  });

  it('test_should_hide_hours_inside_the_six_hour_notice', async () => {
    arrange({ tutors: [tutor('ana', 'Ana')], blocks: [mondayBlock('ana', '06:00', '10:00')] });

    const { slots } = await getCourseAvailability(COURSE, { now: NOW });

    // 06:00 and 07:00 are less than 6 h after 02:00.
    expect(slots.map((s) => s.startTimestamp)).toEqual([at('08:00'), at('09:00')]);
  });

  it('test_should_hide_hours_taken_by_a_session_and_its_buffer_and_respect_the_daily_maximum', async () => {
    arrange({
      tutors: [tutor('ana', 'Ana'), tutor('beto', 'Beto')],
      blocks: [mondayBlock('ana', '10:00', '14:00'), mondayBlock('beto', '10:00', '12:00')],
      schedules: [{ userId: 'beto', timezone: 'America/Bogota', maxHoursPerDay: 1, bufferTime: 15 }],
      sessions: [
        // Ana teaches 11:00–12:00: with the 15 min buffer, 10:00 and 12:00 are gone too.
        { tutorId: 'ana', startTimestamp: new Date(at('11:00')), endTimestamp: new Date(at('12:00')) },
        // Beto already teaches his only hour that day (another course).
        { tutorId: 'beto', startTimestamp: new Date(at('15:00')), endTimestamp: new Date(at('16:00')) },
      ],
    });

    const { slots } = await getCourseAvailability(COURSE, { now: NOW });

    expect(slots).toEqual([
      { startTimestamp: at('13:00'), options: [{ tutorId: 'ana', durations: [60] }] },
    ]);
    expect(sessionRepository.findActiveTimesByTutorsInRange).toHaveBeenCalledWith(
      ['ana', 'beto'],
      new Date(NOW.getTime() - 24 * 60 * 60 * 1000),
      expect.any(Date),
    );
  });

  it('test_should_leave_out_the_viewer_so_a_tutor_cannot_book_themselves', async () => {
    arrange({
      tutors: [tutor('ana', 'Ana'), tutor('beto', 'Beto')],
      blocks: [mondayBlock('ana', '10:00', '11:00'), mondayBlock('beto', '10:00', '11:00')],
    });

    const { tutors, slots } = await getCourseAvailability(COURSE, { viewerId: 'ana', now: NOW });

    expect(tutors.map((t) => t.id)).toEqual(['beto']);
    expect(slots).toEqual([{ startTimestamp: at('10:00'), options: [{ tutorId: 'beto', durations: [60] }] }]);
    expect(availabilityRepository.findAvailabilityByUserIds).toHaveBeenCalledWith(['beto']);
  });

  it('test_should_return_listed_tutors_even_when_they_have_no_hours_left', async () => {
    arrange({ tutors: [tutor('ana', 'Ana', 4, 3)] });

    const { tutors, slots } = await getCourseAvailability(COURSE, { now: NOW });

    expect(tutors.map((t) => t.id)).toEqual(['ana']);
    expect(slots).toEqual([]);
  });

  it('test_should_not_query_the_agenda_when_no_tutor_is_listed', async () => {
    arrange({ tutors: [] });

    await expect(getCourseAvailability(COURSE, { now: NOW })).resolves.toEqual({ tutors: [], slots: [] });
    expect(availabilityRepository.findAvailabilityByUserIds).not.toHaveBeenCalled();
    expect(sessionRepository.findActiveTimesByTutorsInRange).not.toHaveBeenCalled();
  });

  it('test_should_expose_only_public_fields_of_each_tutor', async () => {
    arrange({ tutors: [tutor('ana', 'Ana')] });

    const { tutors } = await getCourseAvailability(COURSE, { now: NOW });

    expect(Object.keys(tutors[0]).sort()).toEqual([
      'acceptsPackages', 'bio', 'id', 'name', 'overallRating', 'overallReviewCount', 'pricePerHour', 'profilePictureUrl', 'rating', 'reviewCount', 'sameUniversity',
    ]);
  });
});
