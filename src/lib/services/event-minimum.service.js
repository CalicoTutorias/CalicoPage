/**
 * Repasos that may not reach their minimum of students (plan F6.5).
 *
 * The daily cron tells every admin about each repaso that starts within
 * REPASO_NOTICE_HOURS below its minimum, once a day: normally two days before
 * and the day before. Nothing is cancelled here: the admin waits, or cancels it
 * from its page (event-admin.service cancelEvent, which queues the refunds).
 */

import * as eventRepo from '../repositories/event.repository';
import * as userRepo from '../repositories/user.repository';
import * as notificationService from './notification.service';
import { REPASO_NOTICE_HOURS, repasoMinStudents } from '@/shared/payments/repaso-pricing';

const HOUR_MS = 3_600_000;
/** The cron runs every 24 h; a second run the same day must not repeat the notice. */
const REPEAT_AFTER_HOURS = 20;

/**
 * Never throws: a failure is logged and the rest of the cron goes on.
 * @returns {Promise<{ belowMinimum: number, notified: number }>}
 */
export async function notifyEventsBelowMinimum({ now = new Date() } = {}) {
  const result = { belowMinimum: 0, notified: 0 };
  try {
    const until = new Date(now.getTime() + REPASO_NOTICE_HOURS * HOUR_MS);
    const events = await eventRepo.findStartingWithMinimum({ after: now, until });
    if (events.length === 0) return result;

    const [stats, adminIds] = await Promise.all([
      eventRepo.adminStatsByEvent(events.map((e) => e.id)),
      userRepo.findActiveAdminIds(),
    ]);
    const since = new Date(now.getTime() - REPEAT_AFTER_HOURS * HOUR_MS);
    for (const event of events) {
      const min = repasoMinStudents(event);
      const { confirmed } = stats.get(event.id);
      if (min === null || confirmed >= min) continue;
      result.belowMinimum += 1;
      result.notified += await notificationService.notifyEventBelowMinimum(adminIds, { event, confirmed, min, since });
    }
  } catch (err) {
    console.error('[event-minimum] Notice failed:', err?.message);
  }
  return result;
}
