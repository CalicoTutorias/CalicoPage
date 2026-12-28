import { MAX_SESSIONS, progressOf, tookPlace } from '@/app/home/profile/_lib/progress';

const NOW = new Date('2026-12-28T15:00:00Z');
const HOUR = 3_600_000;

/** A session that started `hoursAgo` and lasts `minutes`. */
const session = (hoursAgo, { minutes = 60, ...rest } = {}) => {
  const start = NOW.getTime() - hoursAgo * HOUR;
  return {
    status: 'Completed', courseId: 'calculo',
    startTimestamp: new Date(start).toISOString(),
    endTimestamp: new Date(start + minutes * 60_000).toISOString(),
    ...rest,
  };
};

it('test_should_count_a_session_that_ended_without_being_marked_completed', () => {
  expect(progressOf([session(24, { status: 'Accepted' })], NOW)).toMatchObject({ sessions: 1, minutes: 60, courses: 1, booked: false });
});

it('test_should_add_the_real_length_of_each_session', () => {
  expect(progressOf([session(24, { minutes: 90 }), session(48), session(72, { minutes: 120 })], NOW).minutes).toBe(270);
});

it('test_should_count_each_course_once', () => {
  expect(progressOf([session(24), session(48), session(72, { courseId: 'fisica' })], NOW).courses).toBe(2);
});

it.each([
  ['canceled', { status: 'Canceled' }],
  ['rejected', { status: 'Rejected' }],
  ['never accepted', { status: 'Pending' }],
  ['a student who did not come', { noShows: [{ status: 'Confirmed', absentParty: 'Student' }] }],
  ['a no-show under review', { noShows: [{ status: 'Reported', absentParty: 'Tutor' }] }],
])('test_should_leave_out_%s', (_, rest) => {
  expect(progressOf([session(24, rest)], NOW)).toMatchObject({ sessions: 0, minutes: 0, courses: 0, booked: false });
});

it('test_should_leave_out_a_time_the_tutor_missed_and_count_the_one_it_moved_to', () => {
  const missed = session(48);
  const noShows = [{ status: 'Confirmed', absentParty: 'Tutor', sessionStart: missed.startTimestamp }];
  expect(tookPlace({ ...missed, noShows }, NOW)).toBe(false);
  expect(tookPlace({ ...session(24), noShows }, NOW)).toBe(true);
});

it('test_should_count_a_dismissed_report_as_a_session', () => {
  expect(tookPlace(session(24, { noShows: [{ status: 'Dismissed', absentParty: 'Student' }] }), NOW)).toBe(true);
});

it('test_should_say_a_session_is_booked_while_it_has_not_ended', () => {
  expect(progressOf([session(-24, { status: 'Accepted' })], NOW)).toMatchObject({ sessions: 0, booked: true });
  expect(progressOf([session(0.5, { status: 'Accepted' })], NOW)).toMatchObject({ sessions: 0, booked: true });
  expect(progressOf([session(-24, { status: 'Canceled' })], NOW).booked).toBe(false);
});

it('test_should_say_when_older_sessions_may_be_missing', () => {
  const many = Array.from({ length: MAX_SESSIONS }, (_, i) => session(i + 2));
  expect(progressOf(many, NOW).capped).toBe(true);
  expect(progressOf(many.slice(1), NOW).capped).toBe(false);
});
