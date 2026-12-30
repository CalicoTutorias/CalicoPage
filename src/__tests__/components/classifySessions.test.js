/**
 * Unit tests for the tabs of the tutor and student homes (SessionsPanel): which session
 * goes to Today / Upcoming / History, its badge, and when the Meet button shows.
 */

import {
  classifySessions,
  sessionPhase,
  canJoinNow,
  needsStudentReview, sessionAction, sessionTab } from '@/app/components/SessionsPanel/classifySessions';

// Local times: the panel groups by the browser's day.
const at = (h, m = 0, dayOffset = 0) => new Date(2026, 10, 11 + dayOffset, h, m);
const NOW = at(11, 30);

function session(id, start, { minutes = 60, status = 'Accepted', meet = 'https://meet.google.com/abc' } = {}) {
  return {
    id,
    status,
    startTimestamp: start.toISOString(),
    endTimestamp: new Date(start.getTime() + minutes * 60_000).toISOString(),
    googleMeetLink: meet,
  };
}

describe('classifySessions', () => {
  it('keeps every session of today in Today, ended or in progress, earliest first', () => {
    const live = session('live', at(11, 0));
    const ended = session('ended', at(8, 0));
    const later = session('later', at(16, 0));

    const { today, upcoming, history } = classifySessions([later, live, ended], NOW);

    expect(today.map((s) => s.id)).toEqual(['ended', 'live', 'later']);
    expect(upcoming).toEqual([]);
    expect(history).toEqual([]);
  });

  it('keeps a session that started before midnight in Today while it is still in progress', () => {
    const justAfterMidnight = at(0, 5);
    const crossing = session('crossing', at(23, 30, -1));            // 23:30 → 00:30
    const endedYesterday = session('ended', at(22, 0, -1));          // 22:00 → 23:00
    const canceledCrossing = session('c', at(23, 30, -1), { status: 'Canceled' });

    const { today, history } = classifySessions([crossing, endedYesterday, canceledCrossing], justAfterMidnight);

    expect(today.map((s) => s.id)).toEqual(['crossing']);
    expect(history.map((s) => s.id)).toEqual(['c', 'ended']);
    expect(canJoinNow(crossing, justAfterMidnight)).toBe(true);
  });

  it('moves it to History once it ends', () => {
    const crossing = session('crossing', at(23, 30, -1));

    const { today, history } = classifySessions([crossing], at(0, 30));

    expect(today).toEqual([]);
    expect(history.map((s) => s.id)).toEqual(['crossing']);
  });

  it('puts later days in Upcoming and earlier ones in History, latest first', () => {
    const tomorrow = session('tomorrow', at(9, 0, 1));
    const nextWeek = session('nextWeek', at(9, 0, 7));
    const yesterday = session('yesterday', at(9, 0, -1));
    const lastWeek = session('lastWeek', at(9, 0, -7));

    const { upcoming, history } = classifySessions([nextWeek, lastWeek, tomorrow, yesterday], NOW);

    expect(upcoming.map((s) => s.id)).toEqual(['tomorrow', 'nextWeek']);
    expect(history.map((s) => s.id)).toEqual(['yesterday', 'lastWeek']);
  });

  it('sends canceled and rejected sessions to History, even when they were for today or later', () => {
    const canceledToday = session('c1', at(15, 0), { status: 'Canceled' });
    const rejectedTomorrow = session('c2', at(9, 0, 1), { status: 'Rejected' });

    const { today, upcoming, history } = classifySessions([canceledToday, rejectedTomorrow], NOW);

    expect(today).toEqual([]);
    expect(upcoming).toEqual([]);
    expect(history.map((s) => s.id)).toEqual(['c2', 'c1']);
  });
});

describe('sessionPhase', () => {
  it('tells live, ended, scheduled, pending and canceled apart', () => {
    expect(sessionPhase(session('a', at(11, 0)), NOW)).toBe('live');
    expect(sessionPhase(session('b', at(8, 0)), NOW)).toBe('ended');
    expect(sessionPhase(session('c', at(16, 0)), NOW)).toBe('scheduled');
    expect(sessionPhase(session('d', at(16, 0), { status: 'Pending' }), NOW)).toBe('pending');
    expect(sessionPhase(session('e', at(16, 0), { status: 'Canceled' }), NOW)).toBe('canceled');
  });
});

describe('canJoinNow', () => {
  it('shows the Meet button from 15 minutes before the start until the end', () => {
    const s = session('a', at(12, 0), { minutes: 90 });

    expect(canJoinNow(s, at(11, 44))).toBe(false);
    expect(canJoinNow(s, at(11, 45))).toBe(true);
    expect(canJoinNow(s, at(13, 29))).toBe(true);
    expect(canJoinNow(s, at(13, 30))).toBe(false);
  });

  it('never shows it without a link or for a session that is not Accepted', () => {
    expect(canJoinNow(session('a', at(11, 0), { meet: null }), NOW)).toBe(false);
    expect(canJoinNow(session('b', at(11, 0), { status: 'Pending' }), NOW)).toBe(false);
  });
});

describe('needsStudentReview', () => {
  const ended = (reviews, status = 'Accepted') => ({ ...session('a', at(8, 0), { status }), reviews });

  it('asks for a review of a session that ended without one from this student', () => {
    expect(needsStudentReview(ended([]), 'st1', NOW)).toBe(true);
    expect(needsStudentReview(ended([{ studentId: 'st1', status: 'pending' }]), 'st1', NOW)).toBe(true);
    expect(needsStudentReview(ended([{ studentId: 'other', status: 'done' }]), 'st1', NOW)).toBe(true);
  });

  it('does not ask once reviewed, before the end, or for a canceled session', () => {
    expect(needsStudentReview(ended([{ studentId: 'st1', status: 'done' }]), 'st1', NOW)).toBe(false);
    expect(needsStudentReview({ ...session('b', at(16, 0)), reviews: [] }, 'st1', NOW)).toBe(false);
    expect(needsStudentReview(ended([], 'Canceled'), 'st1', NOW)).toBe(false);
  });
});

describe('sessionTab and sessionAction', () => {
  const NOW_ = new Date('2026-10-03T15:00:00Z');
  const make = (startMin, extra = {}) => ({
    id: 's', tutorId: 't', status: 'Accepted', googleMeetLink: 'https://meet.example/x',
    startTimestamp: new Date(NOW_.getTime() + startMin * 60_000).toISOString(),
    endTimestamp: new Date(NOW_.getTime() + (startMin + 60) * 60_000).toISOString(),
    participants: [{ studentId: 'stu' }], reviews: [], payments: [], ...extra,
  });
  const paid = [{ status: 'paid', amount: 45000 }];
  const paidBy = [{ status: 'paid', amount: 45000, studentId: 'stu' }];
  const done = [{ studentId: 'stu', status: 'done', rating: 5 }];

  it.each([
    ['upcoming', make(600)],
    ['upcoming', make(-10)],
    ['upcoming', make(600, { status: 'Pending' })],
    ['past', make(-120)],
    ['past', make(-120, { status: 'Completed' })],
    ['canceled', make(600, { status: 'Canceled' })],
    ['canceled', make(-120, { status: 'Rejected' })],
  ])('puts it in %s %#', (tab, session) => expect(sessionTab(session, NOW_)).toBe(tab));

  it.each([
    ['refund', make(-120, { status: 'Canceled', cancelledBy: 't', payments: paid }), false],
    [null, make(-120, { status: 'Canceled', cancelledBy: 't', payments: paid, isOrganizer: false }), false],
    [null, make(600, { status: 'Canceled', cancelledBy: 'stu', payments: paid }), false],
    ['join', make(10), true],
    ['reschedule', make(600), true],
    [null, make(600), false],
    [null, make(600, { status: 'Pending' }), false],
    ['rebook', make(600, { status: 'Rejected', payments: paidBy }), false],
    ['rebook', make(-120, { status: 'Rejected', payments: paidBy }), false],
    [null, make(600, { status: 'Rejected', payments: paidBy, refundMethod: 'nequi' }), false],
    [null, make(600, { status: 'Rejected', payments: [], organizerId: 'other', isOrganizer: false }), false],
    ['rate', make(-120), false],
    ['rate', make(-120, { status: 'Completed' }), false],
    [null, make(-120, { reviews: done }), false],
    [null, make(-120, { noShows: [{ status: 'Reported', absentParty: 'Tutor' }] }), false],
    [null, make(-120, { status: 'Completed', noShows: [{ status: 'Confirmed', absentParty: 'Student' }] }), false],
  ])('student: %s %#', (action, session, answersChange) => {
    expect(sessionAction(session, { role: 'student', userId: 'stu', answersChange, now: NOW_ })).toBe(action);
  });

  it.each([
    ['answer', make(600, { status: 'Pending' }), true],
    ['detail', make(-120, { status: 'Pending' }), false],
    ['join', make(10), true],
    ['reschedule', make(600), true],
    ['detail', make(600), false],
    ['detail', make(-120, { status: 'Completed' }), false],
    ['detail', make(-120, { status: 'Canceled', payments: paid }), false],
  ])('tutor: %s %#', (action, session, answersChange) => {
    expect(sessionAction(session, { role: 'tutor', userId: 't', answersChange, now: NOW_ })).toBe(action);
  });

  it('keeps what the student has to book again among the coming ones until they do', () => {
    const declined = (startMin, extra) => make(startMin, { status: 'Rejected', payments: paidBy, ...extra });
    expect(sessionTab(declined(600), NOW_, 'stu')).toBe('upcoming');
    expect(sessionTab(declined(-120), NOW_, 'stu')).toBe('upcoming');
    expect(sessionTab(declined(600, { rebookedTo: { id: 'new' } }), NOW_, 'stu')).toBe('canceled');
    expect(sessionTab(declined(600), NOW_, 't')).toBe('canceled'); // the tutor has nothing to do

    const past = declined(-3 * 24 * 60);
    const later = declined(3 * 24 * 60);
    expect(classifySessions([past, later], NOW_, 'stu')).toEqual({ today: [past], upcoming: [later], history: [] });
    expect(classifySessions([past, later], NOW_, 't').history).toEqual([later, past]);
  });
});
