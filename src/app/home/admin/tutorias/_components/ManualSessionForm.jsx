'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { computeSessionAmount } from '@/shared/payments/session-amount';
import {
  PACKAGE_MAX_HOURS, PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, discountSplit, isValidPackageHours, packagePricing, tierForHours,
} from '@/shared/payments/package-math';
import { SESSION_DURATIONS } from '@/shared/sessions/session-duration';
import { bogotaLocalToUtc, utcToBogotaLocalInput } from '@/shared/utils/event-format';
import { createCourseSearcher } from '@/app/services/utils/CourseSearch';
import { AdminService } from '../../../../services/core/AdminService';
import { UserService } from '../../../../services/core/UserService';
import { useI18n } from '../../../../../lib/i18n';
import { CHIP, ERROR_BOX, HINT, INFO_BOX, INPUT, LABEL, MUTED, CARD, SUCCESS_BOX, TONE } from '../../eventos/_components/ui';
import { errorKey } from './errors';

const COURSE_RESULTS_LIMIT = 8;
const OPTION_BUTTON = 'w-full h-auto justify-start rounded-none px-3 py-2 font-normal text-[var(--calico-ink)] hover:bg-[var(--calico-slate-50)] hover:text-[var(--calico-ink)]';
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STUDENT_SEARCH_MIN_LENGTH = 3;
// Admin routes allow 30 requests a minute: wait for the admin to stop typing.
const STUDENT_SEARCH_DELAY_MS = 400;

/** A panel's async state: 'idle' until there is something to load. */
const IDLE = { status: 'idle', items: [] };
const LOADING = { status: 'loading', items: [] };
/** Package choice: none, a new package, or the id of an active one. */
const NO_PACKAGE = '';
const NEW_PACKAGE = 'new';

/** UTC ISO of a Bogotá date + time typed in the exceptional-slot inputs, or null. */
function exceptionalStartIso(date, time) {
  if (!date || !time) return null;
  try {
    return bogotaLocalToUtc(`${date}T${time.slice(0, 5)}`).toISOString();
  } catch {
    return null;
  }
}

/**
 * Form to register a manual session. Each answer unlocks the next one: the
 * course decides the tutors, the tutor decides the dates, the date decides the
 * start times and the start decides which durations fit. The amount is never
 * typed: it follows from the course price and the duration. Typing in the email
 * field searches the people already on file, and only someone without an account
 * must leave a phone or a WhatsApp tag.
 *
 * "Horario excepcional": when the admin already agreed a time with the tutor
 * outside their published availability (or the tutor has none yet), the date,
 * start and duration are typed freely (Bogotá time). The server then only
 * refuses a start in the past or an overlap with another session of the tutor.
 */
export default function ManualSessionForm({ onCreated, refreshToken = 0 }) {
  const { t, formatCurrency, formatDate } = useI18n();
  const formId = useId();
  const id = (name) => `${formId}-${name}`;

  const [courses, setCourses] = useState(LOADING);
  const [coursesReload, setCoursesReload] = useState(0);
  const [courseQuery, setCourseQuery] = useState('');
  const [course, setCourse] = useState(null);

  const [tutors, setTutors] = useState(IDLE);
  const [tutorsReload, setTutorsReload] = useState(0);
  const [tutorId, setTutorId] = useState('');

  const [availability, setAvailability] = useState(IDLE);
  const [availabilityReload, setAvailabilityReload] = useState(0);
  const [timeZone, setTimeZone] = useState(null);
  const [date, setDate] = useState('');
  const [startTimestamp, setStartTimestamp] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(null);
  const [exceptional, setExceptional] = useState(false);
  const [exDate, setExDate] = useState('');
  const [exTime, setExTime] = useState('');
  const [exDuration, setExDuration] = useState(SESSION_DURATIONS[0]);
  // Lazy: today's Bogotá date, the earliest the exceptional date input offers.
  const [todayBogota] = useState(() => utcToBogotaLocalInput(new Date()).slice(0, 10));

  const [phone, setPhone] = useState('');
  const [whatsappTag, setWhatsappTag] = useState('');
  const [email, setEmail] = useState('');
  const [studentSearch, setStudentSearch] = useState({ query: null, failed: false, students: [] });
  const [notes, setNotes] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [packages, setPackages] = useState(LOADING);
  const [packageChoice, setPackageChoice] = useState(NO_PACKAGE);
  const [packageHours, setPackageHours] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  // Hours a package still has after the session just booked: the form stays on it.
  const [continuing, setContinuing] = useState(null);

  useEffect(() => {
    let active = true;
    UserService.getAllCourses({ includeTest: true })
      .then((res) => {
        if (!active) return;
        setCourses(res?.success ? { status: 'ready', items: res.courses } : { status: 'error', items: [] });
      })
      .catch(() => {
        if (active) setCourses({ status: 'error', items: [] });
      });
    return () => { active = false; };
  }, [coursesReload]);

  // Packages are few: load them all and match student, tutor and course here.
  useEffect(() => {
    let active = true;
    AdminService.listSessionPackages()
      .then((res) => {
        if (active) setPackages(res?.success ? { status: 'ready', items: res.packages } : { status: 'error', items: [] });
      })
      .catch(() => {
        if (active) setPackages({ status: 'error', items: [] });
      });
    return () => { active = false; };
  }, [refreshToken]);

  const courseId = course?.id ?? null;
  useEffect(() => {
    if (!courseId) return undefined;
    let active = true;
    AdminService.listManualSessionTutors(courseId)
      .then((res) => {
        if (!active) return;
        setTutors(res?.success ? { status: 'ready', items: res.tutors } : { status: 'error', items: [], res });
      })
      .catch(() => {
        if (active) setTutors({ status: 'error', items: [] });
      });
    return () => { active = false; };
  }, [courseId, tutorsReload]);

  useEffect(() => {
    if (!tutorId) return undefined;
    let active = true;
    AdminService.getManualSessionAvailability(tutorId)
      .then((res) => {
        if (!active) return;
        if (res?.success) {
          setTimeZone(res.timeZone);
          setAvailability({ status: 'ready', items: res.days });
        } else {
          setAvailability({ status: 'error', items: [], res });
        }
      })
      .catch(() => {
        if (active) setAvailability({ status: 'error', items: [] });
      });
    return () => { active = false; };
  }, [tutorId, availabilityReload]);

  const typedEmail = email.trim().toLowerCase();
  const emailLooksComplete = EMAIL_SHAPE.test(typedEmail);
  const searchable = typedEmail.length >= STUDENT_SEARCH_MIN_LENGTH;
  useEffect(() => {
    if (!searchable) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      AdminService.searchManualSessionStudents(typedEmail)
        .then((res) => {
          if (active) setStudentSearch({ query: typedEmail, failed: !res?.success, students: res?.students ?? [] });
        })
        .catch(() => {
          if (active) setStudentSearch({ query: typedEmail, failed: true, students: [] });
        });
    }, STUDENT_SEARCH_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [typedEmail, searchable]);

  const courseSearcher = useMemo(() => createCourseSearcher(courses.items), [courses.items]);
  const courseMatches = courseQuery.trim() ? courseSearcher.search(courseQuery).slice(0, COURSE_RESULTS_LIMIT) : [];

  // Derived, not stored: a reload that takes the chosen slot away empties these on its own.
  const day = availability.items.find((d) => d.date === date) ?? null;
  const slot = day?.slots.find((s) => s.startTimestamp === startTimestamp) ?? null;
  const duration = slot?.durations.includes(durationMinutes) ? durationMinutes : slot?.durations[0] ?? null;
  // What gets booked: the offered slot, or the exceptional time typed by the admin.
  const chosenStart = exceptional ? exceptionalStartIso(exDate, exTime) : slot?.startTimestamp ?? null;
  const chosenDuration = exceptional ? exDuration : duration;

  const chosenTutor = tutors.items.find((tutor) => tutor.id === tutorId) ?? null;
  const hasPrice = !course || Number(course.basePrice) > 0;
  const amount = course && chosenStart && chosenDuration && hasPrice
    ? computeSessionAmount({
      course,
      tutorPrice: chosenTutor?.pricePerHour,
      startTimestamp: chosenStart,
      endTimestamp: new Date(new Date(chosenStart).getTime() + chosenDuration * 60_000),
    })
    : null;

  // Active packages of this same student, tutor and course.
  const matchingPackages = course && tutorId && emailLooksComplete
    ? packages.items.filter((p) => p.status === 'ACTIVE'
      && p.course?.id === course.id && p.tutor?.id === tutorId && p.student?.email === typedEmail)
    : [];
  const chosenPackage = matchingPackages.find((p) => p.id === packageChoice) ?? null;
  // A tutor who does not agree with the discount gets no new packages.
  const tutorDeclines = chosenTutor?.acceptsPackages === false;
  const wantsNewPackage = packageChoice === NEW_PACKAGE && !tutorDeclines;
  const newHours = Number(packageHours);
  const newHoursValid = isValidPackageHours(newHours);
  // Derived, not stored: a package that stops matching falls back to none.
  const packageMode = chosenPackage ? 'existing' : wantsNewPackage && course && tutorId ? 'new' : null;
  const tier = chosenPackage
    ? { discountPercent: chosenPackage.discountPercent, tutorSharePercent: chosenPackage.tutorSharePercent }
    : packageMode === 'new' && newHoursValid ? tierForHours(newHours) : null;
  const pricing = tier && amount !== null ? packagePricing({ originalAmount: amount, ...tier }) : null;
  const durationHours = chosenDuration ? chosenDuration / 60 : 0;
  const exceedsPackage = chosenPackage
    ? durationHours > chosenPackage.remainingHours
    : packageMode === 'new' && newHoursValid && durationHours > newHours;

  const clearSchedule = () => {
    setDate('');
    setStartTimestamp('');
    setDurationMinutes(null);
    setExDate('');
    setExTime('');
  };

  const chooseCourse = (next) => {
    setContinuing(null);
    setCourse(next);
    setCourseQuery('');
    setTutors(next ? LOADING : IDLE);
    setTutorId('');
    setAvailability(IDLE);
    clearSchedule();
  };

  const chooseTutor = (nextTutorId) => {
    setTutorId(nextTutorId);
    setAvailability(nextTutorId ? LOADING : IDLE);
    clearSchedule();
  };

  const reloadAvailability = () => {
    setAvailability(LOADING);
    setAvailabilityReload((n) => n + 1);
  };

  const dayLabel = (isoDate) => formatDate(new Date(`${isoDate}T12:00:00Z`), {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });

  // Derived, not stored: an answer about another search never applies to this one.
  const search = searchable && studentSearch.query === typedEmail ? studentSearch : null;
  const knownStudent = search?.students.find((student) => student.email === typedEmail) ?? null;
  const suggestions = knownStudent ? [] : search?.students ?? [];
  // The server keeps the phone of a registered account whatever is typed here.
  const accountPhone = knownStudent && !knownStudent.external ? knownStudent.phoneNumber : null;
  const phoneToSend = accountPhone ? '' : phone.trim();
  const tagToSend = whatsappTag.trim();
  const knownContact = [knownStudent?.phoneNumber, knownStudent?.whatsappTag && `@${knownStudent.whatsappTag}`]
    .filter(Boolean)
    .join(' · ');

  const canSubmit = Boolean(
    course && tutorId && chosenStart && chosenDuration && hasPrice && email.trim()
    && (knownStudent || phoneToSend || tagToSend)
    && (packageMode !== 'new' || newHoursValid)
    && !exceedsPackage,
  );

  const submit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    setCreated(null);
    setContinuing(null);

    const sentTo = email.trim().toLowerCase();
    try {
      const res = await AdminService.createManualSession({
        tutorId,
        courseId: course.id,
        student: {
          ...(phoneToSend ? { phoneNumber: phoneToSend } : {}),
          ...(tagToSend ? { whatsappTag: tagToSend } : {}),
          email: sentTo,
        },
        startTimestamp: chosenStart,
        durationMinutes: chosenDuration,
        ...(exceptional ? { exceptionalSlot: true } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(!packageMode && couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        ...(packageMode === 'existing' ? { packageId: chosenPackage.id } : {}),
        ...(packageMode === 'new' ? { newPackageHours: newHours } : {}),
      });
      if (!res.success) {
        setError(t(exceptional && res.error === 'SESSION_CONFLICT'
          ? 'admin.manualSessions.exceptional.conflict'
          : errorKey(res, 'admin.manualSessions.errors.create')));
        // Somebody took the slot meanwhile: show what is left instead of the stale list.
        if (res.error === 'SLOT_NOT_AVAILABLE' || res.error === 'SESSION_CONFLICT') reloadAvailability();
        return;
      }
      setCreated({ ...res, sentTo });
      const bookedPackageId = res.session?.payment?.package?.id ?? null;
      const hoursLeft = packageMode === 'existing'
        ? chosenPackage.remainingHours - durationHours
        : packageMode === 'new' ? newHours - durationHours : 0;
      setNotes('');
      setCouponCode('');
      setPackageHours('');
      if (bookedPackageId && hoursLeft > 0) {
        // Same student, tutor and course: only the next date is missing.
        setPackageChoice(bookedPackageId);
        setContinuing({ hours: hoursLeft });
        clearSchedule();
        reloadAvailability();
      } else {
        chooseCourse(null);
        setPhone('');
        setWhatsappTag('');
        setEmail('');
        setPackageChoice(NO_PACKAGE);
      }
      onCreated?.();
    } catch {
      setError(t('admin.manualSessions.errors.create'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={submit} className={`${CARD} p-5 grid grid-cols-1 md:grid-cols-2 gap-4`}>
        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('course')} className={LABEL}>{t('admin.manualSessions.fields.course')}</label>
          {course ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] px-3 py-2 text-sm">
              <span className="min-w-0 truncate text-[var(--calico-ink)]">
                {course.code ? `${course.code} · ` : ''}{course.name}
              </span>
              <Button
                type="button"
                variant="icon"
                size="sm"
                aria-label={t('admin.manualSessions.course.clear')}
                onClick={() => chooseCourse(null)}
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
                placeholder={t('admin.manualSessions.course.searchPlaceholder')}
                disabled={courses.status === 'loading'}
                className={INPUT}
                autoComplete="off"
              />
              {courses.status === 'error' && (
                <div className={`${ERROR_BOX} flex items-center justify-between gap-2 flex-wrap`}>
                  {t('admin.manualSessions.errors.loadCourses')}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setCourses(LOADING);
                      setCoursesReload((n) => n + 1);
                    }}
                  >
                    {t('admin.manualSessions.retry')}
                  </Button>
                </div>
              )}
              {courseQuery.trim() && (
                <ul className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] divide-y divide-[var(--calico-slate-100)] max-h-56 overflow-y-auto">
                  {courseMatches.length === 0 && (
                    <li className={`px-3 py-2 text-sm ${MUTED}`}>{t('admin.manualSessions.course.noResults')}</li>
                  )}
                  {courseMatches.map((c) => (
                    <li key={c.id}>
                      <Button
                        type="button"
                        variant="text"
                        className={OPTION_BUTTON}
                        aria-label={t('admin.manualSessions.course.select', { name: c.name })}
                        onClick={() => chooseCourse(c)}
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
          {!hasPrice && <p className={ERROR_BOX}>{t('admin.manualSessions.errors.NO_PRICE')}</p>}
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('tutor')} className={LABEL}>{t('admin.manualSessions.fields.tutor')}</label>
          <select
            id={id('tutor')}
            required
            value={tutorId}
            onChange={(e) => chooseTutor(e.target.value)}
            disabled={tutors.status !== 'ready' || tutors.items.length === 0}
            className={INPUT}
          >
            <option value="">
              {tutors.status === 'idle' && t('admin.manualSessions.placeholders.tutorNeedsCourse')}
              {tutors.status === 'loading' && t('common.loading')}
              {tutors.status === 'ready' && t('admin.manualSessions.placeholders.tutor')}
              {tutors.status === 'error' && '—'}
            </option>
            {tutors.items.map((tutor) => (
              <option key={tutor.id} value={tutor.id}>{tutor.name}</option>
            ))}
          </select>
          {tutors.status === 'ready' && tutors.items.length === 0 && (
            <p className={INFO_BOX}>{t('admin.manualSessions.course.noTutors')}</p>
          )}
          {tutors.status === 'error' && (
            <div className={`${ERROR_BOX} flex items-center justify-between gap-2 flex-wrap`}>
              {t(errorKey(tutors.res, 'admin.manualSessions.errors.loadTutors'))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTutors(LOADING);
                  setTutorsReload((n) => n + 1);
                }}
              >
                {t('admin.manualSessions.retry')}
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('email')} className={LABEL}>{t('admin.manualSessions.fields.studentEmail')}</label>
          <input
            id={id('email')}
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby={id('email-hint')}
            autoComplete="off"
            className={INPUT}
          />
          <p id={id('email-hint')} className={HINT}>{t('admin.manualSessions.hints.studentEmail')}</p>
          {suggestions.length > 0 && (
            <ul
              aria-label={t('admin.manualSessions.student.suggestions')}
              className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] divide-y divide-[var(--calico-slate-100)] max-h-56 overflow-y-auto"
            >
              {suggestions.map((student) => (
                <li key={student.email}>
                  <Button
                    type="button"
                    variant="text"
                    className={OPTION_BUTTON}
                    aria-label={t('admin.manualSessions.student.select', { email: student.email })}
                    onClick={() => setEmail(student.email)}
                  >
                    <span className="min-w-0 truncate">{student.email}</span>
                    {!student.external && <span className={`min-w-0 truncate text-xs ${MUTED}`}>{student.name}</span>}
                    <span className={`${CHIP} ${student.external ? TONE.neutral : TONE.success} ml-auto`}>
                      {t(student.external ? 'admin.manualSessions.student.noAccountChip' : 'admin.manualSessions.student.registeredChip')}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div aria-live="polite">
            {emailLooksComplete && !search && <p className={HINT}>{t('admin.manualSessions.student.searching')}</p>}
            {emailLooksComplete && search?.failed && <p className={HINT}>{t('admin.manualSessions.student.lookupFailed')}</p>}
            {emailLooksComplete && search && !search.failed && !knownStudent && <p className={HINT}>{t('admin.manualSessions.student.none')}</p>}
            {knownStudent && (
              <div className={INFO_BOX}>
                <p>
                  {knownStudent.external
                    ? t('admin.manualSessions.student.external')
                    : t('admin.manualSessions.student.registered', { name: knownStudent.name })}
                </p>
                {knownContact && <p>{t('admin.manualSessions.student.onFile', { contact: knownContact })}</p>}
              </div>
            )}
          </div>
        </div>

        {!accountPhone && (
          <div className="flex flex-col gap-1 min-w-0">
            <label htmlFor={id('phone')} className={LABEL}>{t('admin.manualSessions.fields.studentPhone')}</label>
            <input
              id={id('phone')}
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+57 300 123 4567"
              aria-describedby={id('contact-hint')}
              autoComplete="off"
              className={INPUT}
            />
          </div>
        )}

        <div className={`flex flex-col gap-1 min-w-0 ${accountPhone ? 'md:col-span-2' : ''}`}>
          <label htmlFor={id('whatsapp-tag')} className={LABEL}>{t('admin.manualSessions.fields.studentWhatsappTag')}</label>
          <input
            id={id('whatsapp-tag')}
            type="text"
            value={whatsappTag}
            onChange={(e) => setWhatsappTag(e.target.value)}
            placeholder={t('admin.manualSessions.placeholders.whatsappTag')}
            aria-describedby={id('contact-hint')}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className={INPUT}
          />
        </div>

        <p id={id('contact-hint')} className={`${HINT} md:col-span-2`}>
          {t(knownStudent ? 'admin.manualSessions.hints.studentContactOptional' : 'admin.manualSessions.hints.studentContact')}
        </p>

        <div className="flex flex-col gap-2 min-w-0 md:col-span-2">
          <label htmlFor={id('exceptional')} className="flex items-start gap-2 cursor-pointer">
            <input
              id={id('exceptional')}
              type="checkbox"
              checked={exceptional}
              onChange={(e) => setExceptional(e.target.checked)}
              disabled={!tutorId}
              aria-describedby={id('exceptional-hint')}
              className="mt-0.5 h-4 w-4 accent-[var(--calico-orange)]"
            />
            <span className="flex flex-col gap-0.5">
              <span className={LABEL}>{t('admin.manualSessions.exceptional.label')}</span>
              <span id={id('exceptional-hint')} className={HINT}>{t('admin.manualSessions.exceptional.hint')}</span>
            </span>
          </label>

          {exceptional ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('ex-date')} className={LABEL}>{t('admin.manualSessions.fields.date')}</label>
                  <input
                    id={id('ex-date')}
                    type="date"
                    required
                    min={todayBogota}
                    value={exDate}
                    onChange={(e) => setExDate(e.target.value)}
                    className={INPUT}
                  />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('ex-time')} className={LABEL}>{t('admin.manualSessions.fields.startTime')}</label>
                  <input
                    id={id('ex-time')}
                    type="time"
                    required
                    value={exTime}
                    onChange={(e) => setExTime(e.target.value)}
                    className={INPUT}
                  />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('ex-duration')} className={LABEL}>{t('admin.manualSessions.fields.duration')}</label>
                  <select
                    id={id('ex-duration')}
                    required
                    value={exDuration}
                    onChange={(e) => setExDuration(Number(e.target.value))}
                    className={INPUT}
                  >
                    {SESSION_DURATIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>{t('admin.manualSessions.durationOption', { minutes })}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className={HINT}>{t('admin.manualSessions.exceptional.timeZone')}</p>
              <p className={INFO_BOX}>{t('admin.manualSessions.exceptional.warning')}</p>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('date')} className={LABEL}>{t('admin.manualSessions.fields.date')}</label>
                  <select
                    id={id('date')}
                    required
                    value={day?.date ?? ''}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setStartTimestamp('');
                    }}
                    disabled={availability.items.length === 0}
                    className={INPUT}
                  >
                    <option value="">
                      {availability.status === 'loading'
                        ? t('common.loading')
                        : t(tutorId ? 'admin.manualSessions.placeholders.date' : 'admin.manualSessions.placeholders.dateNeedsTutor')}
                    </option>
                    {availability.items.map((d) => (
                      <option key={d.date} value={d.date}>{dayLabel(d.date)}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('start')} className={LABEL}>{t('admin.manualSessions.fields.startTime')}</label>
                  <select
                    id={id('start')}
                    required
                    value={slot?.startTimestamp ?? ''}
                    onChange={(e) => setStartTimestamp(e.target.value)}
                    disabled={!day}
                    className={INPUT}
                  >
                    <option value="">
                      {t(day ? 'admin.manualSessions.placeholders.startTime' : 'admin.manualSessions.placeholders.startTimeNeedsDate')}
                    </option>
                    {day?.slots.map((s) => (
                      <option key={s.startTimestamp} value={s.startTimestamp}>{s.time}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <label htmlFor={id('duration')} className={LABEL}>{t('admin.manualSessions.fields.duration')}</label>
                  <select
                    id={id('duration')}
                    required
                    value={duration ?? ''}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    disabled={!slot}
                    className={INPUT}
                  >
                    {!slot && <option value="">{t('admin.manualSessions.placeholders.durationNeedsStart')}</option>}
                    {slot?.durations.map((minutes) => (
                      <option key={minutes} value={minutes}>{t('admin.manualSessions.durationOption', { minutes })}</option>
                    ))}
                  </select>
                </div>
              </div>
              {availability.status === 'ready' && availability.items.length === 0 && (
                <div className={`${INFO_BOX} flex flex-col gap-1`}>
                  <p>{t('admin.manualSessions.noAvailability')}</p>
                  <p>{t('admin.manualSessions.exceptional.useIt')}</p>
                </div>
              )}
              {availability.status === 'ready' && availability.items.length > 0 && timeZone && (
                <p className={HINT}>{t('admin.manualSessions.hints.timeZone', { timeZone })}</p>
              )}
              {availability.status === 'error' && (
                <div className={`${ERROR_BOX} flex items-center justify-between gap-2 flex-wrap`}>
                  {t(errorKey(availability.res, 'admin.manualSessions.errors.loadAvailability'))}
                  <Button type="button" variant="secondary" size="sm" onClick={reloadAvailability}>
                    {t('admin.manualSessions.retry')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <span className={LABEL}>{t('admin.manualSessions.fields.amount')}</span>
          <p className="text-sm font-semibold text-[var(--calico-ink)]" aria-live="polite">
            {amount === null ? '—' : formatCurrency(pricing ? pricing.finalAmount : amount, 'COP')}
            {pricing && pricing.discountAmount > 0 && (
              <span className={`ml-2 font-normal line-through ${MUTED}`}>{formatCurrency(amount, 'COP')}</span>
            )}
          </p>
          <p className={HINT}>{t('admin.manualSessions.hints.amount')}</p>
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1 min-w-0">
              <label htmlFor={id('package')} className={LABEL}>{t('admin.manualSessions.package.label')}</label>
              <select
                id={id('package')}
                value={packageMode === 'existing' ? chosenPackage.id : wantsNewPackage ? NEW_PACKAGE : NO_PACKAGE}
                onChange={(e) => setPackageChoice(e.target.value)}
                disabled={!course || !tutorId}
                aria-describedby={id('package-hint')}
                className={INPUT}
              >
                <option value={NO_PACKAGE}>{t('admin.manualSessions.package.none')}</option>
                {matchingPackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {t('admin.manualSessions.package.existingOption', {
                      used: p.usedHours, committed: p.committedHours, percent: p.discountPercent,
                    })}
                  </option>
                ))}
                {!tutorDeclines && <option value={NEW_PACKAGE}>{t('admin.manualSessions.package.new')}</option>}
              </select>
            </div>
            {packageMode === 'new' && (
              <div className="flex flex-col gap-1 min-w-0">
                <label htmlFor={id('package-hours')} className={LABEL}>{t('admin.manualSessions.package.hours')}</label>
                <input
                  id={id('package-hours')}
                  type="number"
                  inputMode="numeric"
                  min={PACKAGE_MIN_HOURS}
                  max={PACKAGE_MAX_HOURS}
                  step={1}
                  value={packageHours}
                  onChange={(e) => setPackageHours(e.target.value)}
                  className={INPUT}
                />
              </div>
            )}
          </div>
          <p id={id('package-hint')} className={HINT}>
            {t(emailLooksComplete ? 'admin.manualSessions.package.hint' : 'admin.manualSessions.package.hintNeedsStudent', {
              min: PACKAGE_MIN_HOURS,
              tiers: PACKAGE_TIER_RANGES.map((range) => t(
                `admin.manualSessions.package.${range.tutorSharePercent >= 100 ? 'rangeTutor' : 'rangeShared'}`,
                {
                  hours: t(`packageHours.${range.maxHours ? 'between' : 'from'}`, { min: range.minHours, max: range.maxHours }),
                  percent: range.discountPercent,
                  ...discountSplit(range),
                },
              )).join('; '),
            })}
          </p>
          {tutorDeclines && <p className={HINT} role="status">{t('admin.manualSessions.package.tutorDeclines')}</p>}
          {packages.status === 'error' && <p className={HINT}>{t('admin.manualSessions.package.loadFailed')}</p>}
          {packageMode === 'new' && packageHours !== '' && !newHoursValid && (
            <p className={ERROR_BOX}>{t('admin.manualSessions.errors.PACKAGE_INVALID_HOURS')}</p>
          )}
          {tier && (
            <div className={INFO_BOX} aria-live="polite">
              <p>
                {t(tier.tutorSharePercent >= 100
                  ? 'admin.manualSessions.package.tierTutor'
                  : 'admin.manualSessions.package.tierShared', {
                  percent: tier.discountPercent,
                  ...discountSplit(tier),
                })}
              </p>
              {chosenPackage && (
                <p>{t('admin.manualSessions.package.remaining', { hours: chosenPackage.remainingHours })}</p>
              )}
              {pricing && (
                <p>
                  {t('admin.manualSessions.package.preview', {
                    pays: formatCurrency(pricing.finalAmount, 'COP'),
                    discount: formatCurrency(pricing.discountAmount, 'COP'),
                    base: formatCurrency(pricing.tutorPayoutBase, 'COP'),
                  })}
                </p>
              )}
            </div>
          )}
          {exceedsPackage && <p className={ERROR_BOX}>{t('admin.manualSessions.errors.PACKAGE_HOURS_EXCEEDED')}</p>}
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2 md:max-w-xs">
          <label htmlFor={id('couponCode')} className={LABEL}>{t('admin.manualSessions.fields.couponCode')}</label>
          <input
            id={id('couponCode')}
            type="text"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
            disabled={Boolean(packageMode)}
            maxLength={24}
            autoComplete="off"
            aria-describedby={id('couponCode-hint')}
            className={`${INPUT} uppercase`}
          />
          <p id={id('couponCode-hint')} className={HINT}>
            {t(packageMode ? 'admin.manualSessions.package.couponDisabled' : 'admin.manualSessions.hints.couponCode')}
          </p>
        </div>

        <div className="flex flex-col gap-1 min-w-0 md:col-span-2">
          <label htmlFor={id('notes')} className={LABEL}>{t('admin.manualSessions.fields.notes')}</label>
          <textarea
            id={id('notes')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={1000}
            className={INPUT}
          />
        </div>

        <div className="md:col-span-2 flex items-center justify-between gap-3 flex-wrap">
          <p className={HINT}>{t('admin.manualSessions.hints.payment')}</p>
          <Button type="submit" variant="primary" disabled={!canSubmit || submitting}>
            {submitting && <Loader2 className="animate-spin" />}
            {t(submitting ? 'admin.manualSessions.creating' : 'admin.manualSessions.create')}
          </Button>
        </div>
      </form>

      {error && <p role="alert" className={ERROR_BOX}>{error}</p>}

      {continuing && (
        <div role="status" className={`${INFO_BOX} flex items-start justify-between gap-3 flex-wrap`}>
          <span>{t('admin.manualSessions.package.continue', { hours: continuing.hours })}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              chooseCourse(null);
              setPhone('');
              setWhatsappTag('');
              setEmail('');
              setPackageChoice(NO_PACKAGE);
            }}
          >
            {t('admin.manualSessions.package.continueDone')}
          </Button>
        </div>
      )}

      {created && (
        <div role="status" className={`${SUCCESS_BOX} flex items-start gap-2`}>
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-semibold">{t('admin.manualSessions.created.title')}</span>
            <span>
              {t('admin.manualSessions.created.body', {
                course: created.session?.course?.name ?? '',
                tutor: created.session?.tutor?.name ?? '',
                amount: formatCurrency(created.session?.payment?.amount ?? 0, 'COP'),
              })}
            </span>
            {created.session?.payment?.couponCode && (
              <span>
                {t('admin.manualSessions.created.coupon', {
                  code: created.session.payment.couponCode,
                  discount: formatCurrency(created.session.payment.discountAmount ?? 0, 'COP'),
                  original: formatCurrency(created.session.payment.originalAmount ?? 0, 'COP'),
                })}
              </span>
            )}
            {created.session?.payment?.package && (
              <span>
                {t('admin.manualSessions.created.package', {
                  hours: created.session.payment.package.committedHours,
                  percent: created.session.payment.package.discountPercent,
                  discount: formatCurrency(created.session.payment.discountAmount ?? 0, 'COP'),
                  original: formatCurrency(created.session.payment.originalAmount ?? 0, 'COP'),
                })}
              </span>
            )}
            {created.session?.student && !created.session.student.external && (
              <span>{t('admin.manualSessions.created.registeredStudent', { name: created.session.student.name })}</span>
            )}
            {created.emails?.student && (
              <span>
                {t(created.session?.meetLink ? 'admin.manualSessions.created.emailSent' : 'admin.manualSessions.created.emailSentNoLink', { email: created.sentTo })}
              </span>
            )}
            {created.session?.meetLink && (
              <a className="underline" href={created.session.meetLink} target="_blank" rel="noreferrer">
                {t('admin.manualSessions.created.meetLink')}
              </a>
            )}
          </div>
        </div>
      )}
      {created && !created.emails?.student && (
        <p role="alert" className={ERROR_BOX}>{t('admin.manualSessions.created.emailStudentFailed', { email: created.sentTo })}</p>
      )}
      {created && !created.emails?.tutor && (
        <p role="alert" className={ERROR_BOX}>{t('admin.manualSessions.created.emailTutorFailed')}</p>
      )}
      {created && !created.session?.meetLink && (
        <p role="alert" className={ERROR_BOX}>{t('admin.manualSessions.created.calendarWarning')}</p>
      )}
    </div>
  );
}
