/**
 * Seguimiento de tutores (plan F9.1): admin report, read-only, of what each
 * tutor rejected or canceled in a semester, so someone talks with them when
 * they reach the team's rule (shared/tutors/follow-up.js). Nothing here acts
 * on a tutor.
 *
 * No-shows are not recorded yet (plan F7): `noShows` is null until they are.
 */

import * as followUpRepo from '../repositories/tutor-follow-up.repository';
import {
  DEFAULT_FOLLOW_UP_PERIOD,
  FOLLOW_UP_PERIODS,
  FOLLOW_UP_THRESHOLDS,
  followUpPeriodRange,
  followUpReasons,
} from '@/shared/tutors/follow-up';

function followUpError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' });

/**
 * @param {object} [args]
 * @param {'current'|'previous'|'all'} [args.period]
 * @param {Date} [args.now]
 * @returns {Promise<{
 *   period: { key: string, label: string|null, from: Date|null, to: Date|null },
 *   thresholds: { rejected: number, cancelledOrNoShow: number },
 *   tutors: Array<{ id, name, email, suspended: boolean, held: number, rejected: number,
 *     cancelled: number, noShows: null, reasons: string[], incidents: object[] }>,
 * }>} tutors who reached the rule first, then by incidents, then by name.
 */
export async function getTutorFollowUp({ period = DEFAULT_FOLLOW_UP_PERIOD, now = new Date() } = {}) {
  if (!FOLLOW_UP_PERIODS.includes(period)) throw followUpError('INVALID_PERIOD');
  const range = followUpPeriodRange(period, now);

  const [rows, incidents] = await Promise.all([
    followUpRepo.countTutorIncidents(range),
    followUpRepo.listTutorIncidents(range),
  ]);

  const incidentsByTutor = new Map();
  for (const i of incidents) {
    const list = incidentsByTutor.get(i.tutorId) ?? [];
    list.push({
      id: i.id,
      kind: i.kind,
      at: i.at,
      startTimestamp: i.startTimestamp,
      course: { code: i.courseCode, name: i.courseName },
      reason: i.reason || null,
      viaCalico: Boolean(i.viaCalico),
    });
    incidentsByTutor.set(i.tutorId, list);
  }

  const tutors = rows.map((r) => {
    const counts = { rejected: Number(r.rejected) || 0, cancelled: Number(r.cancelled) || 0, noShows: null };
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      suspended: r.isActive === false,
      held: Number(r.held) || 0,
      ...counts,
      reasons: followUpReasons(counts),
      incidents: incidentsByTutor.get(r.id) ?? [],
    };
  });

  tutors.sort((a, b) => (
    (b.reasons.length > 0) - (a.reasons.length > 0)
    || (b.rejected + b.cancelled) - (a.rejected + a.cancelled)
    || byName(a, b)
  ));

  return {
    period: { key: period, ...range },
    thresholds: { ...FOLLOW_UP_THRESHOLDS },
    tutors,
  };
}
