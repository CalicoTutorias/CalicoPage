'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminEventService } from '@/app/services/core/AdminEventService';
import { AdminService } from '@/app/services/core/AdminService';
import { TutorSearchService } from '@/app/services/utils/TutorSearchService';
import { createCourseSearcher } from '@/app/services/utils/CourseSearch';
import { useI18n } from '@/lib/i18n';
import { EVENT_MAX_DURATION_HOURS, validateEventDraft } from '@/shared/events/event-rules';
import {
  EVENT_MAX_SESSIONS, EVENT_MIN_SESSIONS, normalizeSessions, sessionsEnvelope, validateSessions,
} from '@/shared/events/event-sessions';
import { earlyBirdDiscount } from '@/shared/payments/event-pricing';
import { MIN_CHARGE_COP } from '@/shared/payments/fees';
import {
  LEVEL_BASED_RULE, REPASO_POLICY, repasoForecast, repasoHours, repasoSuggestedPrice, repasoTutorMin,
} from '@/shared/payments/repaso-pricing';
import { bogotaLocalToUtc, countKey, utcToBogotaLocalInput } from '@/shared/utils/event-format';
import { CARD, ERROR_BOX, FIELD_ERROR, HINT, INPUT, LABEL, MUTED, TONE, errorKey } from './ui';

const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const COVER_MAX_BYTES = 5 * 1024 * 1024; // mirrors the presign route
const TITLE_MIN = 3;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 5000;
const HTTPS_URL = /^https:\/\/\S+$/;
const LIST_LIMIT = 8;
/** Full-width, left-aligned list option on top of the ghost <Button>. */
const OPTION_BUTTON = 'w-full h-auto justify-start rounded-none px-3 py-2 font-normal text-[var(--calico-ink)] hover:bg-[var(--calico-slate-50)] hover:text-[var(--calico-ink)]';

/** Where each API/rule field shows its message (pricing rules all show under the price). */
const ERROR_SLOT = {
  title: 'title',
  description: 'description',
  coverImageKey: 'cover',
  courseId: 'course',
  tutorIds: 'tutors',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  modality: 'modality',
  autoMeet: 'modality',
  meetingUrl: 'meetingUrl',
  whatsappUrl: 'whatsappUrl',
  timeTbc: 'startsAt',
  durationHours: 'duration',
  sessions: 'sessions',
  location: 'location',
  price: 'price',
  earlyBirdSlots: 'price',
  earlyBirdPercent: 'price',
  requiresApproval: 'price',
  tutorMinPayout: 'price',
};

/**
 * Error slots a change to a form field clears: its own slot plus the slots of
 * the cross-field rules it feeds (start/end, modality/link/location). The
 * early-bird toggle and fields share the price slot, like their rules.
 */
const CLEARED_SLOTS = {
  startsAt: ['startsAt', 'endsAt'],
  endsAt: ['startsAt', 'endsAt'],
  timeTbc: ['startsAt', 'endsAt', 'duration', 'sessions'],
  multiSession: ['startsAt', 'endsAt', 'duration', 'sessions'],
  sessionCount: ['sessions'],
  modality: ['modality', 'meetingUrl', 'whatsappUrl', 'location'],
  meetMode: ['modality', 'meetingUrl', 'whatsappUrl'],
  hasWhatsapp: ['modality', 'meetingUrl', 'whatsappUrl'],
  earlyBird: ['price'],
  paymentMode: ['price'],
};
const slotsClearedBy = (key) => CLEARED_SLOTS[key] ?? [ERROR_SLOT[key] ?? key];

/** Sign-up options of the pricing block, in display order. */
const PAYMENT_MODES = [
  { value: 'wompi', labelKey: 'admin.events.form.paymentMode.wompi', hintKey: 'admin.events.form.paymentMode.wompiHint' },
  { value: 'free', labelKey: 'admin.events.form.paymentMode.free', hintKey: 'admin.events.form.paymentMode.freeHint' },
  { value: 'manual', labelKey: 'admin.events.form.paymentMode.manual', hintKey: 'admin.events.form.hints.requiresApproval' },
];

/** Numbers of the pay rule, for its explanation. */
const LEVEL_HINT = {
  factor: REPASO_POLICY.tutorFactor,
  share: Math.round(REPASO_POLICY.extraTutorShare * 100),
  next: REPASO_POLICY.minStudents + 1,
};

const blankToEmpty = (v) => (v === null || v === undefined ? '' : String(v));

const SESSION_COUNTS = Array.from(
  { length: EVENT_MAX_SESSIONS - EVENT_MIN_SESSIONS + 1 },
  (_, i) => EVENT_MIN_SESSIONS + i,
);
const emptySessionRow = () => ({ date: '', start: '', end: '', durationHours: '' });
const hasSessions = (event) => Array.isArray(event?.sessions) && event.sessions.length >= EVENT_MIN_SESSIONS;

/** Rows of the multi-day block (Bogotá date + HH:mm, or date + hours when TBC). */
function sessionRowsOf(event) {
  if (!hasSessions(event)) return [emptySessionRow(), emptySessionRow()];
  return event.sessions.map((s) => {
    const start = utcToBogotaLocalInput(s.startsAt);
    const end = utcToBogotaLocalInput(s.endsAt);
    return {
      date: start.slice(0, 10),
      start: event.timeTbc ? '' : start.slice(11, 16),
      end: event.timeTbc ? '' : end.slice(11, 16),
      durationHours: blankToEmpty(s.durationHours),
    };
  });
}

/** Meet / Zoom of a stored event: generated, pasted, or none (WhatsApp only). */
function meetModeOf(event) {
  if (event.autoMeet) return 'auto';
  if (event.meetingUrl || !event.whatsappUrl) return 'link';
  return 'none';
}

function initialForm(event) {
  if (!event) {
    return {
      // Repasos use a pasted Zoom/Meet link; the auto-generated Meet stays available.
      title: '', description: '', startsAt: '', endsAt: '', timeTbc: false, date: '', durationHours: '',
      multiSession: false, sessionRows: [emptySessionRow(), emptySessionRow()],
      modality: 'Virtual', meetMode: 'link', meetingUrl: '', hasWhatsapp: false, whatsappUrl: '', location: '',
      price: '', earlyBird: false, earlyBirdSlots: '', earlyBirdPercent: '', paymentMode: 'wompi', isListed: true,
      tutorMinPayout: '', tutorsUnpaid: false,
    };
  }
  return {
    title: event.title ?? '',
    description: event.description ?? '',
    startsAt: event.startsAt ? utcToBogotaLocalInput(event.startsAt) : '',
    endsAt: event.endsAt ? utcToBogotaLocalInput(event.endsAt) : '',
    timeTbc: Boolean(event.timeTbc),
    date: event.timeTbc && event.startsAt ? utcToBogotaLocalInput(event.startsAt).slice(0, 10) : '',
    durationHours: blankToEmpty(event.durationHours),
    multiSession: hasSessions(event),
    sessionRows: sessionRowsOf(event),
    modality: event.modality,
    meetMode: meetModeOf(event),
    meetingUrl: event.autoMeet ? '' : blankToEmpty(event.meetingUrl),
    hasWhatsapp: Boolean(event.whatsappUrl),
    whatsappUrl: blankToEmpty(event.whatsappUrl),
    location: blankToEmpty(event.location),
    ...pricingFields(event),
    tutorMinPayout: blankToEmpty(event.tutorMinPayout),
    tutorsUnpaid: Boolean(event.tutorsUnpaid),
    isListed: Boolean(event.isListed),
  };
}

/**
 * How students sign up: 'wompi' (online payment), 'free' (price 0, confirmed
 * on the spot) or 'manual' (transfer + admin approval = requiresApproval).
 * 'free' is just Wompi mode at price 0, made explicit so it isn't a hidden "0".
 */
function paymentModeOf(event) {
  if (event.requiresApproval) return 'manual';
  return Number(event.price) === 0 ? 'free' : 'wompi';
}

function pricingFields(event) {
  return {
    price: blankToEmpty(event.price),
    earlyBird: event.earlyBirdSlots != null,
    earlyBirdSlots: blankToEmpty(event.earlyBirdSlots),
    earlyBirdPercent: blankToEmpty(event.earlyBirdPercent),
    paymentMode: paymentModeOf(event),
  };
}

const hasRegistrations = (event) => {
  const s = event?.stats;
  return Boolean(s) && (s.confirmed + s.pending + (s.awaitingApproval ?? 0) + (s.rejected ?? 0) + s.canceled) > 0;
};

/** Hours of class of what is typed; 0 while its dates or duration are not usable yet. */
function draftHours(draft) {
  if (draft.sessions) return validateSessions(draft.sessions, draft.timeTbc) ? 0 : repasoHours(draft);
  const hours = repasoHours(draft);
  return hours > 0 && hours <= EVENT_MAX_DURATION_HOURS ? hours : 0;
}

function toUtcIso(local) {
  try {
    return bogotaLocalToUtc(local).toISOString();
  } catch {
    return '';
  }
}

/**
 * Create / edit form for an event. Start and end are typed as Colombia
 * wall-clock and sent as UTC. Validation reuses validateEventDraft (the same
 * rules the API applies) plus a few field checks the API does with zod.
 *
 * Editing: modality / autoMeet are fixed once Published; price, early-bird
 * and requiresApproval are fixed once there are registrations (or the API
 * answers PRICE_LOCKED), and are then left out of the PATCH. An approval
 * event has no early-bird (its price is paid by transfer, not Wompi). The cover key is only sent when the
 * admin changed the cover (undefined = keep, null = remove).
 *
 * `onSaved(event, { calendarWarning? })` runs after a successful save.
 */
export default function EventForm({ event = null, onSaved, onCancel }) {
  const { t, formatCurrency } = useI18n();
  const isEdit = Boolean(event);
  const modalityLocked = event?.status === 'Published';
  // Published: the automatic Meet can be turned on later, never removed.
  const meetModeLocked = modalityLocked && Boolean(event?.autoMeet);
  const uid = useId();
  const id = (name) => `${uid}-${name}`;

  const [form, setForm] = useState(() => initialForm(event));
  const [course, setCourse] = useState(event?.course ?? null);
  const [tutors, setTutors] = useState(event?.tutors ?? []);
  const [priceLocked, setPriceLocked] = useState(() => hasRegistrations(event));
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Cover: keep the current URL, a new file to upload, or a removal.
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreview, setCoverPreview] = useState(event?.coverImageUrl || null);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const uploaded = useRef({ file: null, key: null });
  const fileInputRef = useRef(null);

  const [courses, setCourses] = useState([]);
  const [courseQuery, setCourseQuery] = useState('');
  const [tutorQuery, setTutorQuery] = useState('');
  const [tutorResults, setTutorResults] = useState([]);
  const [tutorsLoaded, setTutorsLoaded] = useState(false);

  const minLabel = formatCurrency(MIN_CHARGE_COP, 'COP');
  /** Editing a field drops the errors it may have fixed; the next submit re-validates. */
  const clearErrors = (slots) => setErrors((prev) => (
    slots.some((slot) => prev[slot]) ? { ...prev, ...Object.fromEntries(slots.map((slot) => [slot, null])) } : prev
  ));
  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    clearErrors(slotsClearedBy(key));
  };
  /**
   * Free drops the early-bird; leaving free clears the stored 0 so a price must
   * be typed. Crossing in or out of free also clears the tutor amount: on a paid
   * repaso it is a minimum, on a free one it is what Calico pays out of pocket.
   */
  const setPaymentMode = (mode) => {
    setForm((f) => ({
      ...f,
      paymentMode: mode,
      ...(mode === 'free' ? { earlyBird: false } : {}),
      ...(f.paymentMode === 'free' && mode !== 'free' && Number(f.price) === 0 ? { price: '' } : {}),
      ...((f.paymentMode === 'free') !== (mode === 'free') ? { tutorMinPayout: '' } : {}),
    }));
    clearErrors(slotsClearedBy('paymentMode'));
  };
  /** How many days: keeps what was typed in the first rows, adds or drops the rest. */
  const setSessionCount = (count) => {
    setForm((f) => ({
      ...f,
      sessionRows: Array.from({ length: count }, (_, i) => f.sessionRows[i] ?? emptySessionRow()),
    }));
    clearErrors(slotsClearedBy('sessionCount'));
  };
  const setSessionRow = (index, key, value) => {
    setForm((f) => ({
      ...f,
      sessionRows: f.sessionRows.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
    clearErrors(['sessions']);
  };

  useEffect(() => {
    let active = true;
    TutorSearchService.getMaterias().then((list) => {
      if (active) setCourses(Array.isArray(list) ? list : []);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const search = tutorQuery.trim();
    const timer = setTimeout(() => {
      AdminService.listApprovedTutors({ status: 'active', search: search || undefined }).then((res) => {
        if (!active) return;
        setTutorResults(res?.success ? res.tutors || [] : []);
        setTutorsLoaded(true);
      });
    }, search ? 300 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tutorQuery]);

  // Revoke the blob preview URL when it changes or on unmount.
  useEffect(() => {
    if (!coverFile || !coverPreview) return undefined;
    return () => URL.revokeObjectURL(coverPreview);
  }, [coverFile, coverPreview]);

  const courseSearcher = useMemo(() => createCourseSearcher(courses), [courses]);
  const courseMatches = courseQuery.trim() ? courseSearcher.search(courseQuery).slice(0, LIST_LIMIT) : [];
  const selectedTutorIds = new Set(tutors.map((x) => x.id));
  const tutorMatches = tutorResults.filter((x) => !selectedTutorIds.has(x.id)).slice(0, LIST_LIMIT);

  const errorText = (code) => {
    const key = `admin.events.form.errors.${code}`;
    const text = t(key, { min: minLabel });
    return text === key ? null : text;
  };

  // ─── Cover ───────────────────────────────────────────────────────────

  const pickCover = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) {
      setErrors((prev) => ({ ...prev, cover: errorText('COVER_TYPE_INVALID') }));
      return;
    }
    if (file.size > COVER_MAX_BYTES) {
      setErrors((prev) => ({ ...prev, cover: errorText('COVER_TOO_LARGE') }));
      return;
    }
    setErrors((prev) => ({ ...prev, cover: null }));
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
    setCoverRemoved(false);
  };

  const removeCover = () => {
    setCoverFile(null);
    setCoverPreview(null);
    setCoverRemoved(true);
  };

  /** undefined = keep the current cover, null = remove it, string = the new key. */
  const resolveCoverKey = async () => {
    if (coverFile) {
      if (uploaded.current.file === coverFile) return uploaded.current.key;
      const res = await AdminEventService.uploadCover(coverFile);
      if (!res.success) throw new Error('COVER_UPLOAD_FAILED');
      uploaded.current = { file: coverFile, key: res.s3Key };
      return res.s3Key;
    }
    if (coverRemoved && event?.coverImageUrl) return null;
    return undefined;
  };

  // ─── Validation and submit ──────────────────────────────────────────

  /** Days of a multi-day repaso, sorted (event-sessions.js shape); null for a single session. */
  const buildSessions = (tbc) => {
    if (!form.multiSession) return null;
    return normalizeSessions(form.sessionRows.map((row) => (tbc
      ? {
          // Hora por confirmar: cada día va 00:00–23:59 y vale su duración.
          startsAt: toUtcIso(`${row.date}T00:00`),
          endsAt: toUtcIso(`${row.date}T23:59`),
          durationHours: String(row.durationHours).trim() === '' ? null : Number(row.durationHours),
        }
      : { startsAt: toUtcIso(`${row.date}T${row.start}`), endsAt: toUtcIso(`${row.date}T${row.end}`), durationHours: null })), tbc);
  };

  const buildDraft = () => {
    const virtual = form.modality === 'Virtual';
    const autoMeet = virtual && form.meetMode === 'auto';
    const intOrNull = (v) => (String(v).trim() === '' ? null : Number(v));
    const isFree = form.paymentMode === 'free';
    const earlyBird = form.earlyBird && form.paymentMode === 'wompi';
    const tbc = form.timeTbc;
    const sessions = buildSessions(tbc);
    let startsAt;
    let endsAt;
    if (sessions) {
      // Varios días: el repaso va del inicio de la primera sesión al fin de la última.
      const envelope = sessions.every((x) => x.startsAt && x.endsAt) ? sessionsEnvelope(sessions) : null;
      startsAt = envelope?.startsAt ?? '';
      endsAt = envelope?.endsAt ?? '';
    } else {
      // Hora por confirmar: start/end solo delimitan el día; vale la duración.
      startsAt = toUtcIso(tbc ? `${form.date}T00:00` : form.startsAt);
      endsAt = toUtcIso(tbc ? `${form.date}T23:59` : form.endsAt);
    }
    return {
      title: form.title.trim(),
      description: form.description.trim(),
      courseId: course?.id ?? null,
      tutorIds: tutors.map((x) => x.id),
      startsAt,
      endsAt,
      timeTbc: tbc,
      durationHours: !sessions && tbc && form.durationHours.trim() !== '' ? Number(form.durationHours) : null,
      sessions,
      modality: form.modality,
      autoMeet,
      // Meet / Zoom y grupo de WhatsApp son independientes: uno, otro o ambos.
      meetingUrl: virtual && form.meetMode === 'link' ? form.meetingUrl.trim() || null : null,
      whatsappUrl: virtual && form.hasWhatsapp ? form.whatsappUrl.trim() || null : null,
      location: virtual ? null : form.location.trim() || null,
      price: isFree ? 0 : form.price.trim() === '' ? null : Number(form.price),
      earlyBirdSlots: earlyBird ? intOrNull(form.earlyBirdSlots) : null,
      earlyBirdPercent: earlyBird ? intOrNull(form.earlyBirdPercent) : null,
      requiresApproval: form.paymentMode === 'manual',
      tutorMinPayout: String(form.tutorMinPayout ?? '').trim() === '' ? null : Number(form.tutorMinPayout),
      // Free: the checkbox is not shown; an empty payment already means "nobody is paid".
      tutorsUnpaid: isFree ? false : form.tutorsUnpaid,
      isListed: form.isListed,
    };
  };

  const validate = (draft) => {
    const found = {};
    if (draft.title.length < TITLE_MIN || draft.title.length > TITLE_MAX) found.title = 'TITLE_INVALID';
    if (!draft.description || draft.description.length > DESCRIPTION_MAX) found.description = 'DESCRIPTION_REQUIRED';
    if (draft.price === null) found.price = 'PRICE_INVALID';
    if (draft.meetingUrl && !HTTPS_URL.test(draft.meetingUrl)) found.meetingUrl = 'MEETING_URL_INVALID';
    if (draft.whatsappUrl && !HTTPS_URL.test(draft.whatsappUrl)) found.whatsappUrl = 'MEETING_URL_INVALID';
    if (draft.modality === 'Virtual') {
      // An option picked but left empty: ask for its own link.
      if (form.meetMode === 'link' && !draft.meetingUrl) found.meetingUrl = 'MEETING_URL_EMPTY';
      if (form.hasWhatsapp && !draft.whatsappUrl) found.whatsappUrl = 'WHATSAPP_URL_EMPTY';
    }
    const problem = validateEventDraft({ ...draft, price: draft.price ?? 0 });
    if (problem && !found[ERROR_SLOT[problem.field]]) found[ERROR_SLOT[problem.field] ?? 'general'] = problem.code;
    const rendered = Object.fromEntries(Object.entries(found).map(([slot, code]) => [slot, errorText(code) ?? code]));
    // A day-specific problem says which day ("Día 2: …").
    if (problem?.field === 'sessions' && problem.index !== undefined && found.sessions === problem.code) {
      rendered.sessions = t('admin.events.form.errors.sessionPrefix', { n: problem.index + 1, message: rendered.sessions });
    }
    return rendered;
  };

  const restorePricing = () => {
    if (event) setForm((f) => ({ ...f, ...pricingFields(event) }));
  };

  const applyServerError = (res) => {
    if (res.code === 'PRICE_LOCKED') {
      setPriceLocked(true);
      restorePricing();
      setErrors({ price: errorText('PRICE_LOCKED') });
      return;
    }
    if (res.code === 'INVALID_STATE') {
      if (res.field === 'modality' || res.field === 'autoMeet') setErrors({ modality: errorText('MODALITY_LOCKED') });
      else if (res.field === 'timeTbc') setErrors({ startsAt: res.error });
      else setGeneralError(t('admin.events.errors.INVALID_STATE'));
      return;
    }
    if (res.code === 'VALIDATION_ERROR' && res.rule) {
      const text = errorText(res.rule) || res.error || t('admin.events.form.errors.generic');
      const slot = ERROR_SLOT[res.field];
      if (slot) setErrors({ [slot]: text });
      else setGeneralError(text);
      return;
    }
    setGeneralError(res.error || t(errorKey(res, 'admin.events.form.errors.generic')));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const draft = buildDraft();
    const problems = validate(draft);
    setGeneralError(problems.general ?? null);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSaving(true);
    let coverImageKey;
    try {
      coverImageKey = await resolveCoverKey();
    } catch {
      setErrors({ cover: errorText('COVER_UPLOAD_FAILED') });
      setSaving(false);
      return;
    }

    const payload = { ...draft, ...(coverImageKey !== undefined ? { coverImageKey } : {}) };
    if (isEdit && modalityLocked) {
      delete payload.modality;
      if (meetModeLocked) delete payload.autoMeet;
    }
    if (isEdit && priceLocked) {
      delete payload.price;
      delete payload.earlyBirdSlots;
      delete payload.earlyBirdPercent;
      delete payload.requiresApproval;
    }

    const res = isEdit
      ? await AdminEventService.update(event.id, payload)
      : await AdminEventService.create(payload);
    if (!res.success) {
      setSaving(false);
      applyServerError(res);
      return;
    }
    // A created draft navigates away: keep the submit disabled until then so a
    // second click can't create a duplicate. Edit mode stays on the page.
    if (isEdit) setSaving(false);
    onSaved(res.event, {
      ...(res.calendarWarning ? { calendarWarning: true } : {}),
      ...(res.notified ? { notified: res.notified } : {}),
    });
  };

  // ─── Render helpers ─────────────────────────────────────────────────

  const describedBy = (name, hint) => [hint && id(`${name}-hint`), errors[name] && id(`${name}-error`)].filter(Boolean).join(' ') || undefined;
  const hintEl = (name, text) => (text ? <p id={id(`${name}-hint`)} className={HINT}>{text}</p> : null);
  const errorEl = (name) => (errors[name] ? <p id={id(`${name}-error`)} className={FIELD_ERROR}>{errors[name]}</p> : null);

  const priceNum = Number(form.price);
  const slotsNum = Number(form.earlyBirdSlots);
  const percentNum = Number(form.earlyBirdPercent);
  const earlyBirdPreview = form.earlyBird && form.paymentMode === 'wompi' && priceNum > 0 && slotsNum > 0 && percentNum > 0 && percentNum < 100
    ? t(countKey('admin.events.form.hints.earlyBirdPreview', slotsNum), {
        slots: slotsNum,
        discounted: formatCurrency(priceNum - earlyBirdDiscount(priceNum, percentNum), 'COP'),
        price: formatCurrency(priceNum, 'COP'),
      })
    : null;

  // Suggested amounts (repaso-pricing.js): only repasos under today's rule, paid
  // and with tutors who charge. They follow the course level, hours and tutors.
  const levelRule = !event || event.earningsRule === LEVEL_BASED_RULE;
  const suggests = levelRule && form.paymentMode !== 'free' && !form.tutorsUnpaid;
  const viaWompi = form.paymentMode === 'wompi';
  const cop = (amount) => formatCurrency(amount, 'COP');
  const hours = suggests ? draftHours(buildDraft()) : 0;
  const suggestedTutorMin = suggests ? repasoTutorMin({ level: course?.complexity, hours }) : null;
  const tutorMin = Number(form.tutorMinPayout) > 0 ? Number(form.tutorMinPayout) : suggestedTutorMin;
  const suggestedPrice = suggests ? repasoSuggestedPrice({ tutorMin, tutorsCount: tutors.length, viaWompi }) : null;
  const forecast = suggests
    ? repasoForecast({
        price: form.price,
        tutorMin,
        tutorsCount: tutors.length,
        viaWompi,
        ...(earlyBirdPreview ? { earlyBirdSlots: slotsNum, earlyBirdPercent: percentNum } : {}),
      })
    : null;
  /** "Suggested: X" with a button that writes it; nothing once the field already has it. */
  const suggestion = (field, amount, text) => (amount !== null && Number(form[field]) !== amount ? (
    <div className="flex flex-wrap items-center gap-2">
      <p className={HINT}>{text}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => set(field, String(amount))}>
        {t('admin.events.form.actions.useSuggested', { amount: cop(amount) })}
      </Button>
    </div>
  ) : null);

  const isVirtual = form.modality === 'Virtual';
  const lockedHint = t('admin.events.form.hints.locked');

  return (
    <form noValidate onSubmit={submit} className={`${CARD} p-4 sm:p-5 flex flex-col gap-5`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold text-[var(--calico-ink)]">
          {isEdit ? t('admin.events.form.editTitle') : t('admin.events.form.createTitle')}
        </h3>
        {onCancel && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('admin.events.form.actions.cancel')} onClick={onCancel}>
            <X />
          </Button>
        )}
      </div>

      {generalError && <p role="alert" className={ERROR_BOX}>{generalError}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Title */}
        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('title')} className={LABEL}>{t('admin.events.form.fields.title')}</label>
          <input
            id={id('title')}
            type="text"
            maxLength={TITLE_MAX}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={describedBy('title')}
            className={INPUT}
          />
          {errorEl('title')}
        </div>

        {/* Description */}
        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('description')} className={LABEL}>{t('admin.events.form.fields.description')}</label>
          <textarea
            id={id('description')}
            rows={5}
            maxLength={DESCRIPTION_MAX}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={describedBy('description')}
            className={INPUT}
          />
          {errorEl('description')}
        </div>

        {/* Cover */}
        <div className="flex flex-col gap-2 min-w-0 md:col-span-2">
          <span className={LABEL}>{t('admin.events.form.fields.cover')}</span>
          {coverPreview ? (
            <div className="flex flex-wrap items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- blob: preview or remote S3 cover; no next/image remotePatterns configured */}
              <img
                src={coverPreview}
                alt=""
                className="w-56 max-w-full aspect-video object-cover rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--calico-slate-50)]"
              />
              <div className="flex flex-col gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <ImagePlus />
                  {t('admin.events.form.cover.replace')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={removeCover}>
                  <Trash2 />
                  {t('admin.events.form.cover.remove')}
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => fileInputRef.current?.click()}>
              <ImagePlus />
              {t('admin.events.form.cover.select')}
            </Button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept={COVER_TYPES.join(',')}
            onChange={pickCover}
            className="hidden"
            aria-label={t('admin.events.form.fields.cover')}
          />
          <p className={HINT}>{t('admin.events.form.hints.cover')}</p>
          {errors.cover && <p className={FIELD_ERROR}>{errors.cover}</p>}
        </div>

        {/* One session, or split over several days */}
        <fieldset className="flex flex-col gap-2 min-w-0 md:col-span-2">
          <legend className={`${LABEL} mb-1`}>{t('admin.events.form.fields.multiSession')}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--calico-ink)]">
            <label htmlFor={id('multiSession-no')} className="flex items-center gap-2">
              <input id={id('multiSession-no')} type="radio" name={id('multiSession')} value="no" checked={!form.multiSession} onChange={() => set('multiSession', false)} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.multiSession.no')}
            </label>
            <label htmlFor={id('multiSession-yes')} className="flex items-center gap-2">
              <input id={id('multiSession-yes')} type="radio" name={id('multiSession')} value="yes" checked={form.multiSession} onChange={() => set('multiSession', true)} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.multiSession.yes')}
            </label>
          </div>
        </fieldset>

        {form.multiSession && (
          <div className="flex flex-col gap-1 min-w-0 sm:max-w-xs md:col-span-2">
            <label htmlFor={id('sessionCount')} className={LABEL}>{t('admin.events.form.fields.sessionCount')}</label>
            <select
              id={id('sessionCount')}
              value={form.sessionRows.length}
              onChange={(e) => setSessionCount(Number(e.target.value))}
              className={INPUT}
            >
              {SESSION_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        )}

        {/* Time to be confirmed: only the day(s) and how long each lasts */}
        <div className="flex flex-col gap-1 md:col-span-2">
          <label className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
            <input
              type="checkbox"
              checked={form.timeTbc}
              onChange={(e) => set('timeTbc', e.target.checked)}
              aria-describedby={id('timeTbc-hint')}
              className="w-4 h-4 accent-[var(--calico-orange)]"
            />
            {t(form.multiSession ? 'admin.events.form.fields.timeTbcSessions' : 'admin.events.form.fields.timeTbc')}
          </label>
          {form.timeTbc && !form.multiSession && hintEl('timeTbc', t('admin.events.form.hints.timeTbc'))}
        </div>

        {form.multiSession ? (
          <div className="flex flex-col gap-2 min-w-0 md:col-span-2">
            {hintEl('sessions', t(form.timeTbc ? 'admin.events.form.hints.sessionsTbc' : 'admin.events.form.hints.sessions'))}
            <ol className="flex flex-col gap-3">
              {form.sessionRows.map((row, index) => {
                const n = index + 1;
                const field = (name) => id(`session-${index}-${name}`);
                return (
                  // Rows are positional (day 1, day 2…): the index is their identity.
                  <li key={index} className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] p-3">
                    <p className={`${LABEL} sm:col-span-3`}>{t('admin.events.form.fields.sessionDay', { n })}</p>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label htmlFor={field('date')} className={LABEL}>{t('admin.events.form.fields.sessionDate', { n })}</label>
                      <input
                        id={field('date')}
                        type="date"
                        value={row.date}
                        onChange={(e) => setSessionRow(index, 'date', e.target.value)}
                        aria-invalid={Boolean(errors.sessions)}
                        className={INPUT}
                      />
                    </div>
                    {form.timeTbc ? (
                      <div className="flex flex-col gap-1 min-w-0">
                        <label htmlFor={field('duration')} className={LABEL}>{t('admin.events.form.fields.sessionDuration', { n })}</label>
                        <input
                          id={field('duration')}
                          type="number"
                          inputMode="decimal"
                          min={0.5}
                          max={12}
                          step={0.5}
                          value={row.durationHours}
                          onChange={(e) => setSessionRow(index, 'durationHours', e.target.value)}
                          aria-invalid={Boolean(errors.sessions)}
                          className={INPUT}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-1 min-w-0">
                          <label htmlFor={field('start')} className={LABEL}>{t('admin.events.form.fields.sessionStart', { n })}</label>
                          <input
                            id={field('start')}
                            type="time"
                            value={row.start}
                            onChange={(e) => setSessionRow(index, 'start', e.target.value)}
                            aria-invalid={Boolean(errors.sessions)}
                            className={INPUT}
                          />
                        </div>
                        <div className="flex flex-col gap-1 min-w-0">
                          <label htmlFor={field('end')} className={LABEL}>{t('admin.events.form.fields.sessionEnd', { n })}</label>
                          <input
                            id={field('end')}
                            type="time"
                            value={row.end}
                            onChange={(e) => setSessionRow(index, 'end', e.target.value)}
                            aria-invalid={Boolean(errors.sessions)}
                            className={INPUT}
                          />
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
            {errors.sessions && <p role="alert" className={FIELD_ERROR}>{errors.sessions}</p>}
          </div>
        ) : form.timeTbc ? (
          <>
            <div className="flex flex-col gap-1 min-w-0">
              <label htmlFor={id('date')} className={LABEL}>{t('admin.events.form.fields.date')}</label>
              <input
                id={id('date')}
                type="date"
                value={form.date}
                onChange={(e) => set('date', e.target.value)}
                aria-invalid={Boolean(errors.startsAt)}
                aria-describedby={describedBy('startsAt')}
                className={INPUT}
              />
              {errorEl('startsAt')}
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <label htmlFor={id('durationHours')} className={LABEL}>{t('admin.events.form.fields.durationHours')}</label>
              <input
                id={id('durationHours')}
                type="number"
                inputMode="decimal"
                min={0.5}
                max={12}
                step={0.5}
                value={form.durationHours}
                onChange={(e) => set('durationHours', e.target.value)}
                aria-invalid={Boolean(errors.duration)}
                aria-describedby={describedBy('duration')}
                className={INPUT}
              />
              {errorEl('duration')}
            </div>
          </>
        ) : (
          <>
            {/* Start / end (Colombia time) */}
            <div className="flex flex-col gap-1 min-w-0">
              <label htmlFor={id('startsAt')} className={LABEL}>{t('admin.events.form.fields.startsAt')}</label>
              <input
                id={id('startsAt')}
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => set('startsAt', e.target.value)}
                aria-invalid={Boolean(errors.startsAt)}
                aria-describedby={describedBy('startsAt', true)}
                className={INPUT}
              />
              {hintEl('startsAt', t('admin.events.form.hints.bogota'))}
              {errorEl('startsAt')}
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <label htmlFor={id('endsAt')} className={LABEL}>{t('admin.events.form.fields.endsAt')}</label>
              <input
                id={id('endsAt')}
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => set('endsAt', e.target.value)}
                aria-invalid={Boolean(errors.endsAt)}
                aria-describedby={describedBy('endsAt', true)}
                className={INPUT}
              />
              {hintEl('endsAt', t('admin.events.form.hints.bogota'))}
              {errorEl('endsAt')}
            </div>
          </>
        )}

        {/* Course (optional) */}
        <div className="flex flex-col gap-1 min-w-0">
          <label htmlFor={id('course')} className={LABEL}>{t('admin.events.form.fields.course')}</label>
          {course ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] px-3 py-2 text-sm">
              <span className="min-w-0 truncate text-[var(--calico-ink)]">
                {course.code ? `${course.code} · ` : ''}{course.name}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('admin.events.form.course.clear')}
                onClick={() => {
                  setCourse(null);
                  clearErrors(['course']);
                }}
              >
                <X />
              </Button>
            </div>
          ) : (
            <>
              <input
                id={id('course')}
                type="search"
                value={courseQuery}
                onChange={(e) => setCourseQuery(e.target.value)}
                placeholder={t('admin.events.form.course.searchPlaceholder')}
                aria-invalid={Boolean(errors.course)}
                aria-describedby={describedBy('course')}
                className={INPUT}
                autoComplete="off"
              />
              {courseQuery.trim() && (
                <ul className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] divide-y divide-[var(--calico-slate-100)] max-h-56 overflow-y-auto">
                  {courseMatches.length === 0 && <li className={`px-3 py-2 text-sm ${MUTED}`}>{t('admin.events.form.course.noResults')}</li>}
                  {courseMatches.map((c) => (
                    <li key={c.id}>
                      <Button
                        type="button"
                        variant="ghost"
                        className={OPTION_BUTTON}
                        aria-label={t('admin.events.form.course.select', { name: c.name })}
                        onClick={() => {
                          setCourse({ id: c.id, name: c.name, code: c.code, complexity: c.complexity });
                          setCourseQuery('');
                          clearErrors(['course']);
                        }}
                      >
                        <span className="font-mono text-xs">{c.code}</span>
                        <span className="min-w-0 truncate">{c.name}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {errorEl('course')}
        </div>

        {/* Tutors (ordered, ≥ 1) */}
        <div className="flex flex-col gap-1 min-w-0">
          <label htmlFor={id('tutors')} className={LABEL}>{t('admin.events.form.fields.tutors')}</label>
          {tutors.length === 0 ? (
            <p className={`text-sm ${MUTED}`}>{t('admin.events.form.tutors.none')}</p>
          ) : (
            <ol className="flex flex-wrap gap-2">
              {tutors.map((tutor, index) => (
                <li key={tutor.id} className="flex items-center gap-1 rounded-full border border-[var(--calico-slate-200)] bg-[var(--calico-slate-50)] pl-3 pr-1 py-0.5 text-sm text-[var(--calico-ink)]">
                  <span>{index + 1}. {tutor.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('admin.events.form.tutors.remove', { name: tutor.name })}
                    onClick={() => {
                      setTutors((list) => list.filter((x) => x.id !== tutor.id));
                      clearErrors(['tutors']);
                    }}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <input
            id={id('tutors')}
            type="search"
            value={tutorQuery}
            onChange={(e) => setTutorQuery(e.target.value)}
            placeholder={t('admin.events.form.tutors.searchPlaceholder')}
            aria-invalid={Boolean(errors.tutors)}
            aria-describedby={describedBy('tutors', true)}
            className={INPUT}
            autoComplete="off"
          />
          <ul className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] divide-y divide-[var(--calico-slate-100)] max-h-56 overflow-y-auto">
            {tutorsLoaded && tutorMatches.length === 0 && (
              <li className={`px-3 py-2 text-sm ${MUTED}`}>{t('admin.events.form.tutors.noResults')}</li>
            )}
            {tutorMatches.map((tutor) => (
              <li key={tutor.id}>
                <Button
                  type="button"
                  variant="ghost"
                  className={OPTION_BUTTON}
                  aria-label={t('admin.events.form.tutors.add', { name: tutor.name })}
                  onClick={() => {
                    setTutors((list) => [...list, { id: tutor.id, name: tutor.name, email: tutor.email }]);
                    clearErrors(['tutors']);
                  }}
                >
                  <Plus className="text-[var(--calico-orange-text)]" />
                  <span className="min-w-0 truncate">{tutor.name}</span>
                  <span className={`min-w-0 truncate text-xs ${MUTED}`}>{tutor.email}</span>
                </Button>
              </li>
            ))}
          </ul>
          {hintEl('tutors', t('admin.events.form.hints.tutors'))}
          {errorEl('tutors')}
        </div>

        {/* Modality */}
        <fieldset
          className="flex flex-col gap-2 min-w-0 md:col-span-2"
          disabled={modalityLocked}
          title={modalityLocked ? lockedHint : undefined}
        >
          <legend className={`${LABEL} mb-1`}>{t('admin.events.form.fields.modality')}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--calico-ink)]">
            <label htmlFor={id('modality-virtual')} className="flex items-center gap-2">
              <input id={id('modality-virtual')} type="radio" name={id('modality')} value="Virtual" checked={isVirtual} onChange={() => set('modality', 'Virtual')} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.modality.virtual')}
            </label>
            <label htmlFor={id('modality-inPerson')} className="flex items-center gap-2">
              <input id={id('modality-inPerson')} type="radio" name={id('modality')} value="InPerson" checked={!isVirtual} onChange={() => set('modality', 'InPerson')} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.modality.inPerson')}
            </label>
          </div>
          {modalityLocked && <p className={HINT}>{lockedHint}</p>}
          {errorEl('modality')}
        </fieldset>

        {isVirtual && (
          <fieldset
            className="flex flex-col gap-2 min-w-0 md:col-span-2 pl-1 sm:pl-6 text-sm text-[var(--calico-ink)]"
            disabled={meetModeLocked}
            title={meetModeLocked ? lockedHint : undefined}
          >
            <label htmlFor={id('meetMode-auto')} className="flex items-center gap-2">
              <input id={id('meetMode-auto')} type="radio" name={id('meetMode')} value="auto" checked={form.meetMode === 'auto'} onChange={() => set('meetMode', 'auto')} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.modality.autoMeet')}
            </label>
            {form.meetMode === 'auto' && !meetModeLocked && (
              <p className={`${HINT} pl-6`}>
                {t(form.timeTbc ? 'admin.events.form.hints.autoMeetTbc' : 'admin.events.form.modality.autoMeetHint')}
              </p>
            )}
            <label htmlFor={id('meetMode-link')} className="flex items-center gap-2">
              <input id={id('meetMode-link')} type="radio" name={id('meetMode')} value="link" checked={form.meetMode === 'link'} onChange={() => set('meetMode', 'link')} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.modality.pasteLink')}
            </label>
            <label htmlFor={id('meetMode-none')} className="flex items-center gap-2">
              <input id={id('meetMode-none')} type="radio" name={id('meetMode')} value="none" checked={form.meetMode === 'none'} onChange={() => set('meetMode', 'none')} className="accent-[var(--calico-orange)]" />
              {t('admin.events.form.modality.noMeeting')}
            </label>
            {/* "At least one link" when neither a meeting nor the WhatsApp group is set. */}
            {form.meetMode !== 'link' && errorEl('meetingUrl')}
          </fieldset>
        )}

        {isVirtual && form.meetMode === 'link' && (
          <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
            <label htmlFor={id('meetingUrl')} className={LABEL}>{t('admin.events.form.fields.meetingUrl')}</label>
            <input
              id={id('meetingUrl')}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={form.meetingUrl}
              onChange={(e) => set('meetingUrl', e.target.value)}
              aria-invalid={Boolean(errors.meetingUrl)}
              aria-describedby={describedBy('meetingUrl')}
              className={INPUT}
            />
            {errorEl('meetingUrl')}
          </div>
        )}

        {/* WhatsApp group: with the Meet / Zoom or on its own. Outside the
            locked fieldset so it can be added after publishing. */}
        {isVirtual && (
          <div className="flex flex-col gap-1 md:col-span-2 pl-1 sm:pl-6">
            <label htmlFor={id('hasWhatsapp')} className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
              <input
                id={id('hasWhatsapp')}
                type="checkbox"
                checked={form.hasWhatsapp}
                onChange={(e) => set('hasWhatsapp', e.target.checked)}
                className="w-4 h-4 accent-[var(--calico-orange)]"
              />
              {t('admin.events.form.fields.addWhatsapp')}
            </label>
          </div>
        )}

        {isVirtual && form.hasWhatsapp && (
          <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
            <label htmlFor={id('whatsappUrl')} className={LABEL}>{t('admin.events.form.fields.whatsappUrl')}</label>
            <input
              id={id('whatsappUrl')}
              type="url"
              inputMode="url"
              placeholder="https://chat.whatsapp.com/…"
              value={form.whatsappUrl}
              onChange={(e) => set('whatsappUrl', e.target.value)}
              aria-invalid={Boolean(errors.whatsappUrl)}
              aria-describedby={describedBy('whatsappUrl', true)}
              className={INPUT}
            />
            {hintEl('whatsappUrl', t('admin.events.form.hints.whatsappUrl'))}
            {errorEl('whatsappUrl')}
          </div>
        )}

        {!isVirtual && (
          <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
            <label htmlFor={id('location')} className={LABEL}>{t('admin.events.form.fields.location')}</label>
            <input
              id={id('location')}
              type="text"
              maxLength={300}
              value={form.location}
              onChange={(e) => set('location', e.target.value)}
              aria-invalid={Boolean(errors.location)}
              aria-describedby={describedBy('location')}
              className={INPUT}
            />
            {errorEl('location')}
          </div>
        )}

        {/* Pricing */}
        <fieldset className="flex flex-col gap-3 min-w-0 md:col-span-2" disabled={priceLocked}>
          {/* How students sign up: Wompi (online, same checkout as a tutoring
              session), free (price 0, confirmed on the spot) or manual
              (transfer + admin approval) = requiresApproval. */}
          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className={`${LABEL} mb-1`}>{t('admin.events.form.fields.paymentMode')}</legend>
            {PAYMENT_MODES.map(({ value, labelKey, hintKey }) => (
              <div key={value} className="flex flex-col gap-1">
                <label htmlFor={id(`paymentMode-${value}`)} className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
                  <input
                    id={id(`paymentMode-${value}`)}
                    type="radio"
                    name={id('paymentMode')}
                    value={value}
                    checked={form.paymentMode === value}
                    onChange={() => setPaymentMode(value)}
                    aria-describedby={id(`paymentMode-${value}-hint`)}
                    className="accent-[var(--calico-orange)]"
                  />
                  {t(labelKey)}
                </label>
                <p id={id(`paymentMode-${value}-hint`)} className={`${HINT} pl-6`}>{t(hintKey)}</p>
              </div>
            ))}
          </fieldset>

          {form.paymentMode !== 'free' && (
            <div className="flex flex-col gap-1 sm:max-w-xs">
              <label htmlFor={id('price')} className={LABEL}>{t('admin.events.form.fields.price')}</label>
              <input
                id={id('price')}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={form.price}
                onChange={(e) => set('price', e.target.value)}
                aria-invalid={Boolean(errors.price)}
                aria-describedby={describedBy('price', true)}
                className={INPUT}
              />
              {hintEl('price', priceLocked ? t('admin.events.form.hints.priceLocked') : t('admin.events.form.hints.price', { min: minLabel }))}
            </div>
          )}
          {!priceLocked && suggests && (suggestedPrice === null
            ? <p className={HINT}>{t('admin.events.form.hints.suggestedPriceMissing')}</p>
            : suggestion('price', suggestedPrice, t('admin.events.form.hints.suggestedPrice', {
                price: cop(suggestedPrice),
                students: REPASO_POLICY.minStudents,
                tutors: cop(tutorMin * Math.max(1, tutors.length)),
                calico: cop(REPASO_POLICY.calicoMin),
              })))}

          {form.paymentMode === 'wompi' && (
            <label className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
              <input
                type="checkbox"
                checked={form.earlyBird}
                onChange={(e) => set('earlyBird', e.target.checked)}
                className="w-4 h-4 accent-[var(--calico-orange)]"
              />
              {t('admin.events.form.fields.earlyBird')}
            </label>
          )}
          {form.earlyBird && form.paymentMode === 'wompi' && (
            <div className="flex flex-col gap-2 pl-1 sm:pl-6">
              <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('earlyBirdSlots')} className={LABEL}>{t('admin.events.form.fields.earlyBirdSlots')}</label>
                  <input
                    id={id('earlyBirdSlots')}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000}
                    step={1}
                    value={form.earlyBirdSlots}
                    onChange={(e) => set('earlyBirdSlots', e.target.value)}
                    className={INPUT}
                  />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('earlyBirdPercent')} className={LABEL}>{t('admin.events.form.fields.earlyBirdPercent')}</label>
                  <input
                    id={id('earlyBirdPercent')}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={99}
                    step={1}
                    value={form.earlyBirdPercent}
                    onChange={(e) => set('earlyBirdPercent', e.target.value)}
                    className={INPUT}
                  />
                </div>
              </div>
              <p className={HINT}>{t('admin.events.form.hints.earlyBird', { min: minLabel })}</p>
              {earlyBirdPreview && (
                <p className="text-sm font-medium text-[var(--calico-ink)] bg-[var(--calico-slate-50)] rounded-[var(--radius-lg)] px-3 py-2 self-start">
                  {earlyBirdPreview}
                </p>
              )}
            </div>
          )}
          {forecast && (
            <p className={`text-sm rounded-[var(--radius-lg)] px-3 py-2 self-start ${forecast.belowCalicoMin ? TONE.warning : TONE.neutral}`}>
              {t(`admin.events.form.hints.${forecast.belowCalicoMin ? 'forecastLow' : 'forecast'}`, {
                students: forecast.students,
                tutors: cop(forecast.tutors),
                calico: cop(forecast.calico),
                min: cop(REPASO_POLICY.calicoMin),
              })}
            </p>
          )}
          {errorEl('price')}
        </fieldset>

        {/* Tutor pay: internal to Calico, so it stays editable after sign-ups
            (it changes nothing for the students). */}
        <fieldset className="flex flex-col gap-3 min-w-0 md:col-span-2">
          <legend className={`${LABEL} mb-1`}>{t('admin.events.form.fields.tutorPay')}</legend>
          {/* A free repaso collects nothing: its tutors are only paid what is typed
              here, and Calico pays it out of pocket (event-earnings.js). */}
          {form.paymentMode === 'free' ? (
            <div className="flex flex-col gap-1 sm:max-w-md">
              <label htmlFor={id('tutorFreePayout')} className={LABEL}>{t('admin.events.form.fields.tutorFreePayout')}</label>
              <input
                id={id('tutorFreePayout')}
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={form.tutorMinPayout}
                onChange={(e) => set('tutorMinPayout', e.target.value)}
                aria-describedby={id('tutorFreePayout-hint')}
                className={`${INPUT} sm:max-w-xs`}
              />
              <p id={id('tutorFreePayout-hint')} className={HINT}>{t('admin.events.form.hints.tutorPayFree')}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
                <input
                  type="checkbox"
                  checked={form.tutorsUnpaid}
                  onChange={(e) => set('tutorsUnpaid', e.target.checked)}
                  aria-describedby={id('tutorsUnpaid-hint')}
                  className="w-4 h-4 accent-[var(--calico-orange)]"
                />
                {t('admin.events.form.fields.tutorsUnpaid')}
              </label>
              <p id={id('tutorsUnpaid-hint')} className={`${HINT} pl-6`}>{t(`admin.events.form.hints.${levelRule ? 'tutorsUnpaidLevel' : 'tutorsUnpaid'}`)}</p>
            </div>
          )}
          {!form.tutorsUnpaid && form.paymentMode !== 'free' && (
            <div className="flex flex-col gap-1 sm:max-w-xs">
              <label htmlFor={id('tutorMinPayout')} className={LABEL}>{t('admin.events.form.fields.tutorMinPayout')}</label>
              <input
                id={id('tutorMinPayout')}
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={form.tutorMinPayout}
                onChange={(e) => set('tutorMinPayout', e.target.value)}
                placeholder={suggestedTutorMin === null ? undefined : String(suggestedTutorMin)}
                aria-describedby={id('tutorMinPayout-hint')}
                className={INPUT}
              />
              <p id={id('tutorMinPayout-hint')} className={HINT}>
                {levelRule ? t('admin.events.form.hints.tutorMinPayoutLevel', LEVEL_HINT) : t('admin.events.form.hints.tutorMinPayout')}
              </p>
            </div>
          )}
          {suggests && suggestion('tutorMinPayout', suggestedTutorMin, t(
            `admin.events.form.hints.${course?.complexity ? 'suggestedTutorMin' : 'suggestedTutorMinNoCourse'}`,
            {
              amount: cop(suggestedTutorMin ?? 0),
              level: t(`availability.courseSummary.complexityLevel.${course?.complexity ?? REPASO_POLICY.defaultLevel}`),
              hours: Math.round(hours * 100) / 100,
            },
          ))}
        </fieldset>

        {/* Listed */}
        <div className="flex flex-col gap-1 md:col-span-2">
          <label className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
            <input
              type="checkbox"
              checked={form.isListed}
              onChange={(e) => set('isListed', e.target.checked)}
              className="w-4 h-4 accent-[var(--calico-orange)]"
            />
            {t('admin.events.form.fields.isListed')}
          </label>
          <p className={HINT}>{t('admin.events.form.hints.isListed')}</p>
        </div>
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-[var(--calico-slate-100)] pt-4">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            {t('admin.events.form.actions.cancel')}
          </Button>
        )}
        <Button type="submit" variant="cta" disabled={saving}>
          {saving
            ? t('admin.events.form.actions.saving')
            : isEdit ? t('admin.events.form.actions.save') : t('admin.events.form.actions.create')}
        </Button>
      </div>
    </form>
  );
}
