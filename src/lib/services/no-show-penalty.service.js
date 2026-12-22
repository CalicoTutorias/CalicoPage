/**
 * Penalty of a tutor who did not show up and whose student got the money back
 * (plan F7-A): Calico keeps 30 % instead of 20 % of the next session they give,
 * and only of that one. Moving the session to another time has no penalty.
 *
 * The share is stored on each payment when it is created, so the penalty is
 * charged once that next session is over: `settlePenalties` runs before anyone
 * reads what tutors are owed (Dinero → Pagar a tutores, the tutor's own
 * payments) and in the daily job. Nothing to charge costs one query.
 */

import * as noShowRepo from '../repositories/session-no-show.repository';

/**
 * Never throws: a failure is logged and the penalty waits for the next run.
 * @param {{ tutorId?: string|null, now?: Date }} [args] one tutor, or everyone
 * @returns {Promise<{ applied: number }>}
 */
export async function settlePenalties({ tutorId = null, now = new Date() } = {}) {
  let applied = 0;
  try {
    // One at a time: two penalties of one tutor go to two different sessions.
    for (const penalty of await noShowRepo.listPendingPenalties({ tutorId })) {
      if (await noShowRepo.applyPenalty(penalty, now)) applied += 1;
    }
  } catch (err) {
    console.error('[no-show-penalty] Could not settle penalties:', err?.message);
  }
  return { applied };
}

/** Penalties still waiting for the tutor's next session, for Dinero → Pagar a tutores. */
export async function listPendingPenalties() {
  const rows = await noShowRepo.listPendingPenalties();
  return rows.map((r) => ({
    id: r.id,
    tutor: r.tutor,
    sessionId: r.session.id,
    sessionStart: r.sessionStart,
    course: r.session.course,
    decidedAt: r.decidedAt,
  }));
}
