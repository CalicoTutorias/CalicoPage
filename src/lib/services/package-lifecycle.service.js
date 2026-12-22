/**
 * How a prepaid package ends (plan F5-B, B5). Rules and amounts:
 * src/shared/payments/prepaid-package.js.
 *
 *   Expiry (daily cron): the student is told 30 days before; 3 days after the
 *     expiry it is closed and what was not used stays with Calico.
 *   Student refund: only when no hour was used. 100 % in the first 5 business
 *     days after the purchase, 95 % later.
 *   Calico refund (an admin, when the tutor cannot go on): 100 % of the hours
 *     left. The student then says how they want it.
 *   Another tutor (an admin): the hours left are booked with them from now on;
 *     sessions already given stay with whoever gave them.
 *
 * The last two need the booked sessions canceled first. Refunds are sent by hand.
 */

import * as academicRepo from '../repositories/academic.repository';
import * as availabilityRepo from '../repositories/availability.repository';
import * as packageRepo from '../repositories/session-package.repository';
import * as auditService from './admin-audit.service';
import * as emailService from './email.service';
import * as notificationService from './notification.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { MINUTES_PER_HOUR } from '@/shared/payments/package-math';
import {
  PREPAID_CLOSE_GRACE_DAYS, PREPAID_REFUND_CAUSES, PREPAID_REMIND_DAYS, hasOpenSessions, isPrepaid, prepaidBalance,
  prepaidDurations, prepaidRefund,
} from '@/shared/payments/prepaid-package';
import { maxSessionMinutesOf } from '@/shared/sessions/session-duration';

const { ADMIN_ACTIONS } = auditService;
const DAY_MS = 24 * 3_600_000;

/** Money back only by transfer: credit for another session is what they had. */
export const PACKAGE_REFUND_METHODS = Object.freeze(['llave', 'nequi']);

/** Code → HTTP status. */
export const PACKAGE_ERROR_STATUS = Object.freeze({
  PACKAGE_NOT_FOUND: 404,
  REFUND_METHOD_REQUIRED: 400,
  REFUND_DETAILS_REQUIRED: 400,
  PACKAGE_CLOSED: 409,
  PACKAGE_EXPIRED: 409,
  PACKAGE_STARTED: 409,
  PACKAGE_HAS_SESSIONS: 409,
  PACKAGE_NO_HOURS_LEFT: 409,
  PACKAGE_TUTOR_DECLINED: 409,
  SAME_TUTOR: 409,
  SELF_BOOKING: 409,
  TUTOR_NOT_OFFERING: 409,
});

function packageError(code) {
  return Object.assign(new Error(code), { code });
}

const hoursOf = (minutes) => minutes / MINUTES_PER_HOUR;

/** `expiresAt` is the first instant that no longer counts: the day before is the last one. */
const lastDayOf = (pkg) => new Date(new Date(pkg.expiresAt).getTime() - 1);

async function quietly(what, packageId, task) {
  try {
    await task();
  } catch (err) {
    console.error(`[package-lifecycle] ${what} failed`, { packageId, err: err?.message });
  }
}

const toResult = (pkg) => ({
  id: pkg.id,
  status: pkg.status,
  closeReason: pkg.closeReason,
  refund: pkg.refundStatus === 'None'
    ? null
    : { status: pkg.refundStatus, amount: Number(pkg.refundAmount), method: pkg.refundMethod },
  tutor: pkg.tutor,
  remainingMinutes: prepaidBalance(pkg, pkg.payments).remainingMinutes,
});

/** The package, checked again once nobody can book on it. */
function assertOpen(pkg) {
  if (pkg.status !== 'ACTIVE') throw packageError('PACKAGE_CLOSED');
}

async function loadPrepaid(id) {
  const pkg = await packageRepo.findById(id);
  if (!pkg || !isPrepaid(pkg)) throw packageError('PACKAGE_NOT_FOUND');
  return pkg;
}

/** Why Calico cannot give back the hours left (an error code), or null. */
function refundBlocker(pkg) {
  if (pkg.status !== 'ACTIVE') return 'PACKAGE_CLOSED';
  if (hasOpenSessions(pkg.payments)) return 'PACKAGE_HAS_SESSIONS';
  if (prepaidRefund(pkg, pkg.payments, PREPAID_REFUND_CAUSES.PROVIDER) <= 0) return 'PACKAGE_NO_HOURS_LEFT';
  return null;
}

/** Why the hours left cannot go to another tutor (an error code), or null. */
function tutorChangeBlocker(pkg, now) {
  if (pkg.status !== 'ACTIVE') return 'PACKAGE_CLOSED';
  if (now >= pkg.expiresAt) return 'PACKAGE_EXPIRED';
  if (hasOpenSessions(pkg.payments)) return 'PACKAGE_HAS_SESSIONS';
  if (prepaidBalance(pkg, pkg.payments).remainingMinutes === 0) return 'PACKAGE_NO_HOURS_LEFT';
  return null;
}

const closing = (pkg, closeReason, now) => ({
  status: 'CLOSED', closedAt: now, closeReason, usedMinutes: prepaidBalance(pkg, pkg.payments).usedMinutes,
});

// ─── The student's packages ──────────────────────────────────────────────

/**
 * What a student bought: hours left, until when, which lengths they can still
 * book and what they would get back today.
 */
export async function listForStudent(studentId, now = new Date()) {
  const packages = await packageRepo.findPrepaidByStudent(studentId);
  const schedules = await availabilityRepo.findSchedulesByUserIds([...new Set(packages.map((p) => p.tutor.id))]);
  const scheduleOf = new Map(schedules.map((s) => [s.userId, s]));
  return packages.map((pkg) => {
    const { remainingMinutes } = prepaidBalance(pkg, pkg.payments);
    const open = pkg.status === 'ACTIVE' && now < pkg.expiresAt;
    return {
      ...toResult(pkg),
      course: pkg.course,
      hours: pkg.committedMinutes / MINUTES_PER_HOUR,
      amount: Number(pkg.amount),
      paidAt: pkg.paidAt,
      expiresAt: pkg.expiresAt,
      lastDay: lastDayOf(pkg),
      durations: open ? prepaidDurations(remainingMinutes, maxSessionMinutesOf(scheduleOf.get(pkg.tutor.id))) : [],
      refundable: open ? prepaidRefund(pkg, pkg.payments, PREPAID_REFUND_CAUSES.STUDENT, now) : 0,
    };
  });
}

// ─── The admin's list ────────────────────────────────────────────────────

/**
 * Every prepaid package with what an admin can do with it today. `blocked` says
 * why an action is not possible; `openSessions` are the ones that must be
 * canceled (or decided, if someone reported a "No llegó") first.
 */
export async function listForAdmin({ status, search, limit = 25, offset = 0 } = {}, now = new Date()) {
  const { items, total } = await packageRepo.findPrepaidPage({ status, search, limit, offset });
  return {
    total,
    limit,
    offset,
    items: items.map((pkg) => {
      const { student, course, payments } = pkg;
      return {
        ...toResult(pkg),
        student: { id: student.id, name: student.name, email: student.email },
        course,
        hours: hoursOf(pkg.committedMinutes),
        amount: Number(pkg.amount),
        paidAt: pkg.paidAt,
        lastDay: lastDayOf(pkg),
        closedAt: pkg.closedAt,
        forfeitedAmount: Number(pkg.forfeitedAmount ?? 0),
        refundable: prepaidRefund(pkg, payments, PREPAID_REFUND_CAUSES.PROVIDER),
        openSessions: payments.filter((p) => hasOpenSessions([p])).map(({ session }) => ({
          id: session.id, startTimestamp: session.startTimestamp, ended: new Date(session.endTimestamp) <= now,
        })),
        blocked: { refund: refundBlocker(pkg), tutor: tutorChangeBlocker(pkg, now) },
      };
    }),
  };
}

/** Who could take the hours left: the other tutors of the course. */
export async function listTutorCandidates(packageId) {
  const pkg = await loadPrepaid(packageId);
  const tutors = await academicRepo.findOfferingTutorsForCourse(pkg.course.id);
  return tutors
    .filter((t) => t.id !== pkg.tutor.id && t.id !== pkg.student.id)
    .map(({ id, name, email, acceptsPackages }) => ({ id, name, email, acceptsPackages }));
}

// ─── Expiry ──────────────────────────────────────────────────────────────

async function remindOne(pkg, now) {
  const { remainingMinutes } = prepaidBalance(pkg, pkg.payments);
  // Marked first: a second run at the same time must not tell them twice.
  if (!(await packageRepo.markReminded(pkg.id, now)) || remainingMinutes === 0) return false;
  const hoursLeft = hoursOf(remainingMinutes);
  const lastDay = lastDayOf(pkg);
  await notificationService.notifyPackageExpiring({ pkg, hoursLeft, lastDay });
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  await quietly('Expiry email', pkg.id, () => emailService.sendPackageExpiring(pkg.student, {
    hoursLeft, lastDay, courseName: pkg.course.name, tutorName: pkg.tutor.name,
    bookLink: `${baseUrl}/home/buscar-tutores/tutor/${encodeURIComponent(pkg.tutor.id)}?courseId=${encodeURIComponent(pkg.course.id)}`,
  }));
  return true;
}

/** @returns {Promise<boolean>} false when it waits: a session or a "No llegó" is still open. */
async function closeExpired(id, now) {
  let pkg;
  try {
    pkg = await packageRepo.updateLocked(id, (locked) => {
      assertOpen(locked);
      if (hasOpenSessions(locked.payments)) throw packageError('PACKAGE_HAS_SESSIONS');
      return { ...closing(locked, 'Expired', now), forfeitedAmount: prepaidBalance(locked, locked.payments).remainingAmount };
    });
  } catch (err) {
    if (['PACKAGE_CLOSED', 'PACKAGE_HAS_SESSIONS'].includes(err?.code)) return false;
    throw err;
  }
  const { remainingMinutes } = prepaidBalance(pkg, pkg.payments);
  if (remainingMinutes > 0) {
    await quietly('Expired notice', id, () => notificationService.notifyPackageExpired({ pkg, hoursLeft: hoursOf(remainingMinutes) }));
  }
  return true;
}

/**
 * Tells students about packages about to expire and closes the expired ones.
 * Never throws: a package that fails is counted and tried again the next day.
 * @returns {Promise<{ reminded: number, closed: number, failed: number }>}
 */
export async function runPackageExpiry({ now = new Date() } = {}) {
  const result = { reminded: 0, closed: 0, failed: 0 };
  const each = async (list, key, task) => {
    for (const item of await list()) {
      try {
        if (await task(item)) result[key] += 1;
      } catch (err) {
        result.failed += 1;
        console.error('[package-lifecycle] Expiry failed', { packageId: item.id ?? item, err: err?.message });
      }
    }
  };
  try {
    const until = new Date(now.getTime() + PREPAID_REMIND_DAYS * DAY_MS);
    await each(() => packageRepo.findToRemind({ now, until }), 'reminded', (pkg) => remindOne(pkg, now));
    const expiredBefore = new Date(now.getTime() - PREPAID_CLOSE_GRACE_DAYS * DAY_MS);
    await each(() => packageRepo.findExpiredIds({ expiredBefore }), 'closed', (id) => closeExpired(id, now));
  } catch (err) {
    result.failed += 1;
    console.error('[package-lifecycle] Expiry run failed', err?.message);
  }
  return result;
}

// ─── Refund ──────────────────────────────────────────────────────────────

function readMethod({ refundMethod, refundMethodDetails }) {
  if (!PACKAGE_REFUND_METHODS.includes(refundMethod)) throw packageError('REFUND_METHOD_REQUIRED');
  const details = refundMethodDetails?.trim() || null;
  // Unlike a session's, this one always goes by transfer: say where to.
  if (!details) throw packageError('REFUND_DETAILS_REQUIRED');
  return { refundMethod, refundMethodDetails: details };
}

/**
 * The student wants their money back (no hour used), or says how they want the
 * refund of a package Calico closed.
 */
export async function refundByStudent({ packageId, studentId, refundMethod, refundMethodDetails, now = new Date() }) {
  const found = await loadPrepaid(packageId);
  // Someone else's package answers like one that does not exist.
  if (found.student.id !== studentId) throw packageError('PACKAGE_NOT_FOUND');
  const method = readMethod({ refundMethod, refundMethodDetails });

  if (found.status !== 'ACTIVE') {
    if (!(await packageRepo.setRefundMethod(packageId, method))) throw packageError('PACKAGE_CLOSED');
    return toResult(await packageRepo.findById(packageId));
  }

  const pkg = await packageRepo.updateLocked(packageId, (locked) => {
    assertOpen(locked);
    if (now >= locked.expiresAt) throw packageError('PACKAGE_EXPIRED');
    const refundAmount = prepaidRefund(locked, locked.payments, PREPAID_REFUND_CAUSES.STUDENT, now);
    if (refundAmount <= 0) throw packageError('PACKAGE_STARTED'); // used or booked an hour
    return { ...closing(locked, 'Refunded', now), closedById: studentId, refundStatus: 'Pending', refundAmount, ...method };
  });
  invalidateAllMetrics();
  await quietly('Refund notice', packageId, () => (
    notificationService.notifyPackageRefunded({ pkg, amount: pkg.refundAmount, byCalico: false })
  ));
  return toResult(pkg);
}

/** Calico gives back every hour left: the tutor cannot go on. */
export async function refundByCalico({ packageId, adminId, reason, request = null, now = new Date() }) {
  await loadPrepaid(packageId);
  const pkg = await packageRepo.updateLocked(packageId, (locked) => {
    const blocker = refundBlocker(locked);
    if (blocker) throw packageError(blocker);
    const refundAmount = prepaidRefund(locked, locked.payments, PREPAID_REFUND_CAUSES.PROVIDER);
    return { ...closing(locked, 'Refunded', now), closedById: adminId, refundStatus: 'Pending', refundAmount, refundReason: reason };
  });
  invalidateAllMetrics();
  await auditService.logAction({
    adminId, action: ADMIN_ACTIONS.SESSION_PACKAGE_REFUND, targetType: 'SessionPackage', targetId: packageId,
    payload: { reason, refundAmount: Number(pkg.refundAmount), usedMinutes: pkg.usedMinutes }, request,
  });
  await quietly('Refund notice', packageId, () => (
    notificationService.notifyPackageRefunded({ pkg, amount: pkg.refundAmount, byCalico: true })
  ));
  return toResult(pkg);
}

// ─── Another tutor ───────────────────────────────────────────────────────

/** The hours left go to `tutorId`, at the same price: the package keeps its own. */
export async function changeTutor({ packageId, tutorId, adminId, request = null, now = new Date() }) {
  const before = await loadPrepaid(packageId);
  if (tutorId === before.student.id) throw packageError('SELF_BOOKING');
  const tutor = (await academicRepo.findOfferingTutorsForCourse(before.course.id)).find((t) => t.id === tutorId);
  if (!tutor) throw packageError('TUTOR_NOT_OFFERING');
  if (!tutor.acceptsPackages) throw packageError('PACKAGE_TUTOR_DECLINED');

  let fromTutor;
  const pkg = await packageRepo.updateLocked(packageId, (locked) => {
    if (locked.tutor.id === tutorId) throw packageError('SAME_TUTOR');
    const blocker = tutorChangeBlocker(locked, now);
    if (blocker) throw packageError(blocker);
    fromTutor = locked.tutor;
    return { tutorId };
  });
  await auditService.logAction({
    adminId, action: ADMIN_ACTIONS.SESSION_PACKAGE_TUTOR, targetType: 'SessionPackage', targetId: packageId,
    payload: { fromTutor, toTutor: pkg.tutor }, request,
  });
  const result = toResult(pkg);
  await quietly('Tutor change notice', packageId, () => (
    notificationService.notifyPackageTutorChanged({ pkg, fromTutor, hoursLeft: hoursOf(result.remainingMinutes) })
  ));
  return result;
}
