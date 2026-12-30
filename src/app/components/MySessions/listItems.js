/**
 * Joins tutoring sessions and events in one list for "Mis sesiones" and
 * filters it. Pure: the filters live in the address of the page.
 */

import { utcToBogotaLocalInput } from '@/shared/utils/event-format';
import { eventMoment, eventTab } from '../Events/eventMoment';
import { sessionTab } from '../SessionsPanel/classifySessions';

export const TABS = ['upcoming', 'past', 'canceled'];

// Values in the address, in Spanish like the rest of the site's.
const TAB_PARAM = { upcoming: 'proximas', past: 'pasadas', canceled: 'canceladas' };
const TYPE_PARAM = { all: '', sessions: 'tutorias', events: 'eventos' };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const keyOf = (map, value, fallback) => Object.keys(map).find((key) => map[key] === value) ?? fallback;
const dayOf = (value) => utcToBogotaLocalInput(value).slice(0, 10);

/** Reads the filters of an address; what it does not know counts as no filter. */
export function readFilters(params) {
  const day = (name) => (DAY_RE.test(params.get(name) ?? '') ? params.get(name) : '');
  return {
    tab: keyOf(TAB_PARAM, params.get('estado'), 'upcoming'),
    type: keyOf(TYPE_PARAM, params.get('tipo'), 'all'),
    course: params.get('materia') ?? '',
    from: day('desde'),
    to: day('hasta'),
  };
}

/** The query of some filters, without the ones at rest ('' when none is set). */
export function filtersQuery({ tab, type, course, from, to }) {
  const params = new URLSearchParams();
  if (tab !== 'upcoming') params.set('estado', TAB_PARAM[tab]);
  if (type !== 'all') params.set('tipo', TYPE_PARAM[type]);
  if (course) params.set('materia', course);
  if (from) params.set('desde', from);
  if (to) params.set('hasta', to);
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** One entry per session and event: { kind, id, tab, start, end, course, session | event + registration }. */
export function toItems({ sessions, events }, now = new Date(), userId = null) {
  return [
    ...sessions.filter((session) => session?.startTimestamp).map((session) => ({
      kind: 'session', id: session.id, tab: sessionTab(session, now, userId),
      start: session.startTimestamp, end: session.endTimestamp, course: session.course, session,
    })),
    ...events.filter(({ event }) => event).map(({ event, registration }) => {
      const { start, end } = eventMoment(event, now);
      return { kind: 'event', id: event.id, tab: eventTab(event, registration, now), start, end, course: event.course, event, registration };
    }),
  ];
}

/** Subjects present in the list, by name: [{ value, label }]. */
export function courseOptions(items) {
  const names = new Map();
  for (const { course } of items) if (course?.id) names.set(course.id, course.name);
  return [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** Everything but the tab, so each tab can say how many it holds. Dates are days in Bogotá, both included. */
export function applyFilters(items, { type, course, from, to }) {
  return items.filter((item) => (
    (type === 'all' || (type === 'events') === (item.kind === 'event'))
    && (!course || item.course?.id === course)
    && (!from || dayOf(item.end) >= from)
    && (!to || dayOf(item.start) <= to)
  ));
}

/** The items of a tab: what comes next first; past and canceled, latest first. */
export function itemsOfTab(items, tab) {
  const order = tab === 'upcoming' ? 1 : -1;
  return items
    .filter((item) => item.tab === tab)
    .sort((a, b) => order * (new Date(a.start) - new Date(b.start)));
}
