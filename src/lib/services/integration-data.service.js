/**
 * What other applications can read through /api/integrations/v1.
 *
 * Every response is built field by field from the admin services, never by
 * spreading a row: a field added to the panel does not reach the integration
 * until someone lists it here. Left out on purpose: emails, phones, payout
 * keys ("llaves"), students' identities, Meet and WhatsApp links, free text
 * written by people (notes, cancellation reasons) and money other than the
 * public price of a course or an event.
 *
 * Tutor applications are the one exception to the contacts and free text
 * rules: their scope exists to read who applied, how to reach them and what
 * they answered. The payout key, the grades file, the video links and the
 * rejection reason stay in the panel.
 */

import * as adminSessionsService from './admin-sessions.service';
import * as eventAdminService from './event-admin.service';
import * as courseManagement from './course-management.service';
import * as metricsService from './admin-metrics.service';
import * as tutorApplicationService from './tutor-application.service';

const courseRef = (c) => (c ? { id: c.id, code: c.code, name: c.name } : null);
const personRef = (p) => (p ? { id: p.id, name: p.name } : null);

function toSession(s) {
  return {
    id: s.id,
    status: s.status,
    source: s.source,
    startsAt: s.startTimestamp,
    endsAt: s.endTimestamp,
    createdAt: s.createdAt,
    course: courseRef(s.course),
    tutor: personRef(s.tutor),
    studentsCount: s.students.length,
    canceledAt: s.cancellation?.at ?? null,
  };
}

export async function listSessions(query) {
  const { items, total, limit, offset } = await adminSessionsService.listSessions(query);
  return { sessions: items.map(toSession), total, limit, offset };
}

function toEvent(e) {
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    status: e.derivedStatus,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timeToBeConfirmed: e.timeTbc,
    modality: e.modality,
    price: e.price,
    isListed: e.isListed,
    course: courseRef(e.course),
    tutors: e.tutors.map(personRef),
    registrations: {
      confirmed: e.stats?.confirmed ?? 0,
      pendingPayment: e.stats?.pending ?? 0,
      pendingApproval: e.stats?.awaitingApproval ?? 0,
      canceled: e.stats?.canceled ?? 0,
    },
  };
}

export async function listEvents({ filter }) {
  const events = await eventAdminService.listEventsAdmin({ filter });
  return { events: events.map(toEvent), total: events.length };
}

function toCourse(c) {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    complexity: c.complexity,
    basePrice: Number(c.basePrice),
    career: courseRef(c.career),
    approvedTutorsCount: c.approvedTutorCount,
  };
}

export async function listCourses({ search, limit, offset }) {
  const { courses, total } = await courseManagement.listCoursesForAdmin({ search, limit, offset });
  return { courses: courses.map(toCourse), total, limit, offset };
}

const activity = (m) => ({
  sessionsHeld: m.held,
  sessionsUpcoming: m.upcoming,
  sessionsCanceled: m.canceled,
  hoursHeld: m.hoursHeld,
  cancellationRate: m.cancellationRate,
  eventsHeld: m.events.count,
  eventsUpcoming: m.projected.events,
});

/** Activity of a period. The money of the same report stays in the panel. */
export async function getMetrics(period) {
  const data = await metricsService.getPeriodMetrics(period);
  return {
    period: data.period,
    previousPeriod: data.previousPeriod,
    current: activity(data.summary.current),
    previous: activity(data.summary.previous),
    buckets: data.buckets.map((b) => ({ from: b.from, to: b.to, ...activity(b) })),
    topCourses: data.rankings.courses.map((c) => ({ ...courseRef(c), sessions: c.sessions, hours: c.hours })),
    topTutors: data.rankings.tutors.map((p) => ({ ...personRef(p), sessions: p.sessions, hours: p.hours })),
  };
}

function toApplication(a) {
  return {
    id: a.id,
    status: a.status,
    createdAt: a.createdAt,
    reviewedAt: a.reviewedAt,
    applicant: {
      ...personRef(a.applicant),
      email: a.applicant.email,
      phone: a.applicant.phone,
      career: courseRef(a.applicant.career),
    },
    reasonsToTeach: a.reasonsToTeach,
    monitoringExperience: a.monitoringExperience,
    hasGrades: a.hasGrades,
    courses: a.courses.map((c) => ({ ...courseRef(c), experience: c.experience, hasVideo: c.hasVideo })),
  };
}

export async function listApplications(query) {
  const { items, total, limit, offset } = await tutorApplicationService.listApplications(query);
  return { applications: items.map(toApplication), total, limit, offset };
}
