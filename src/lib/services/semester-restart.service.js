/**
 * Semester Restart Service (plan F9.8).
 *
 * Schedules change every semester, so when one starts an admin deletes the
 * published hours of all the tutors and each one goes through the first steps
 * again: watch the videos, read the rules and publish this semester's hours.
 * Until then they do not show in the students' search (listing-visibility.js).
 */

import * as repo from '../repositories/semester-restart.repository';
import * as auditService from './admin-audit.service';
import { notifySemesterRestart } from './notification.service';
import { listOnboardingProgress } from './tutor-onboarding.service';

/** A second restart this soon is a repeated click: it would undo what tutors just did. */
export const RESTART_COOLDOWN_MS = 60 * 60 * 1000;

/** What the admin sees before restarting, and how far each tutor has got since. */
export async function getSemesterStatus() {
  const [last, hours, tutors] = await Promise.all([
    repo.findLastRestart(), repo.countPublishedHours(), listOnboardingProgress(),
  ]);
  return {
    last: last && { createdAt: last.createdAt, by: last.createdBy?.name ?? null, blockCount: last.blockCount },
    hours,
    total: tutors.length,
    pending: tutors.filter((tutor) => tutor.missing.length > 0),
  };
}

/** @throws RESTARTED_RECENTLY when there was another one in the last hour */
export async function restartSemester({ adminId, request, now = new Date() }) {
  const result = await repo.restart({ adminId, notSince: new Date(now.getTime() - RESTART_COOLDOWN_MS) });
  if (!result) {
    const err = new Error('The semester was restarted less than an hour ago');
    err.code = 'RESTARTED_RECENTLY';
    throw err;
  }

  const { id, tutorCount, blockCount, activeTutorIds } = result;
  await auditService.logAction({
    adminId,
    action: auditService.ADMIN_ACTIONS.SEMESTER_RESTART,
    targetType: 'SemesterRestart',
    targetId: id,
    payload: { tutorCount, blockCount },
    request,
  });
  await notifySemesterRestart(activeTutorIds);
  return { tutorCount, blockCount };
}
