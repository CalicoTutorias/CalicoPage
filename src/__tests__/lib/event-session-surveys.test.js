/**
 * @jest-environment node
 *
 * Survey and material rules of a multi-day repaso (src/shared/events/event-sessions.js):
 * one survey per day, open from the end of that day; one material package,
 * open with the survey of every ended day and locked again when the next day
 * ends. A one-session event keeps its single survey (index 0) from endsAt.
 */

import {
  isSurveySessionIndex, materialsUnlocked, pendingSurveySession, surveySessionCount, surveySessionEnd, surveySessionStates,
} from '@/shared/events/event-sessions';

const HOUR = 3_600_000;
const D1_END = new Date('2026-11-28T23:00:00.000Z');
const D2_END = new Date('2026-11-29T17:00:00.000Z');
const day = (end) => ({ startsAt: new Date(end.getTime() - 3 * HOUR).toISOString(), endsAt: end.toISOString(), durationHours: null });
const multiDay = { endsAt: D2_END, sessions: [day(D1_END), day(D2_END)] };
const single = { endsAt: D1_END, sessions: null };

const BEFORE = new Date(D1_END.getTime() - 1);
const BETWEEN = new Date(D1_END.getTime() + HOUR);
const AFTER = new Date(D2_END.getTime() + HOUR);
const set = (...indexes) => new Set(indexes);

describe('surveys per day', () => {
  it('one survey per day; one for a one-session event (an empty or single sessions list counts as one)', () => {
    expect(surveySessionCount(multiDay)).toBe(2);
    expect(surveySessionCount(single)).toBe(1);
    expect(surveySessionCount({ endsAt: D1_END, sessions: [day(D1_END)] })).toBe(1);
  });

  it('only existing integer indexes are valid', () => {
    expect([0, 1].map((i) => isSurveySessionIndex(multiDay, i))).toEqual([true, true]);
    expect([2, -1, 0.5, '0', null, undefined].map((i) => isSurveySessionIndex(multiDay, i))).toEqual(Array(6).fill(false));
    expect(isSurveySessionIndex(single, 0)).toBe(true);
    expect(isSurveySessionIndex(single, 1)).toBe(false);
  });

  it('each survey opens when its day ends; the only one, when the event ends', () => {
    expect(surveySessionEnd(multiDay, 0)).toEqual(D1_END);
    expect(surveySessionEnd(multiDay, 1)).toEqual(D2_END);
    expect(surveySessionEnd(single, 0)).toEqual(D1_END);
  });

  it('states through the days', () => {
    expect(surveySessionStates(multiDay, set(), BEFORE).map((s) => s.status)).toEqual(['locked', 'locked']);
    expect(surveySessionStates(multiDay, set(), D1_END).map((s) => s.status)).toEqual(['pending', 'locked']);
    expect(surveySessionStates(multiDay, set(0), BETWEEN).map((s) => s.status)).toEqual(['submitted', 'locked']);
    expect(surveySessionStates(multiDay, set(0), AFTER).map((s) => s.status)).toEqual(['submitted', 'pending']);
    // An answer for a day that has not ended (its date was moved) does not count yet.
    expect(surveySessionStates(multiDay, set(1), BETWEEN).map((s) => s.status)).toEqual(['pending', 'locked']);
  });

  it('the pending survey is the first ended day not answered', () => {
    expect(pendingSurveySession(multiDay, set(), BEFORE)).toBeNull();
    expect(pendingSurveySession(multiDay, set(), AFTER)).toBe(0);
    expect(pendingSurveySession(multiDay, set(0), AFTER)).toBe(1);
    expect(pendingSurveySession(multiDay, set(0, 1), AFTER)).toBeNull();
    expect(pendingSurveySession(single, set(), D1_END)).toBe(0);
  });
});

describe('materialsUnlocked (one package)', () => {
  it('closed before the first day ends', () => {
    expect(materialsUnlocked(multiDay, set(), BEFORE)).toBe(false);
  });

  it('between the days: open with the day 1 survey', () => {
    expect(materialsUnlocked(multiDay, set(), BETWEEN)).toBe(false);
    expect(materialsUnlocked(multiDay, set(0), BETWEEN)).toBe(true);
  });

  it('after day 2: locked again until its survey; skipping day 1 is not enough', () => {
    expect(materialsUnlocked(multiDay, set(0), AFTER)).toBe(false);
    expect(materialsUnlocked(multiDay, set(1), AFTER)).toBe(false);
    expect(materialsUnlocked(multiDay, set(0, 1), AFTER)).toBe(true);
  });

  it('a one-session event: open once its survey is answered, as before', () => {
    expect(materialsUnlocked(single, set(), D1_END)).toBe(false);
    expect(materialsUnlocked(single, set(0), D1_END)).toBe(true);
    expect(materialsUnlocked(single, set(0), BEFORE)).toBe(false);
  });
});
