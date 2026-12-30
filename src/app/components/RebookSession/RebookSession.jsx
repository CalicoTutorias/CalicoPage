'use client';

/**
 * /sessions/[id]/reagendar — the student whose tutor declined, or did not answer
 * in time, chooses again: first what to keep (the time with another tutor, the
 * tutor at another time, or neither) and then the tutor or the hour, with the
 * payment they already made. If nothing suits them, they ask for the refund. What can be chosen comes
 * from the server (session-rebook.service), which checks it again.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, MessageCircle, UserRoundCheck, UsersRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { TutorChip } from '@/components/ui/tutor-chip';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { useAuth } from '../../context/SecureAuthContext';
import { TutorConfirmationService } from '../../services/core/TutorConfirmationService';
import { TutoringSessionService } from '../../services/core/TutoringSessionService';
import BookingCalendar from '../AvailabilityCalendar/BookingCalendar';
import { orderHours } from '../AvailabilityCalendar/bookingHours';
import { useHourFormat } from '../AvailabilityCalendar/useHourFormat';
import CalicoCat from '../BrandMotion/CalicoCat';
import YarnLoader from '../BrandMotion/YarnLoader';
import CancellationModal from '../CancellationModal/CancellationModal';
import HourTutors from '../CourseAvailability/HourTutors';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../SupportFAB/supportConfig';

const NS = 'rebook';
/** Codes of the server with a text of their own. */
const KNOWN_ERRORS = ['SESSION_CONFLICT', 'OUTSIDE_AVAILABILITY', 'MAX_SESSIONS_REACHED', 'REBOOK_NOT_AVAILABLE', 'TUTOR_NOT_ELIGIBLE', 'NOTICE_TOO_SHORT', 'RATE_LIMITED'];

/** What the student keeps. */
const PATHS = [
  { id: 'sameTime', Icon: UserRoundCheck },
  { id: 'sameTutor', Icon: CalendarClock },
  { id: 'other', Icon: UsersRound },
];

/** The hours of `slots` with the tutors that `keep` lets in. */
const slotsWith = (slots, keep) => slots
  .map((slot) => ({ ...slot, options: slot.options.filter(({ tutorId }) => keep(tutorId)) }))
  .filter((slot) => slot.options.length > 0);

/** One of the ways to book again: a big radio button that says what it keeps. */
function PathOption({ Icon, title, hint, checked, disabled, onSelect }) {
  return (
    <label
      className={`flex min-w-0 items-start gap-3 rounded-[var(--radius-lg)] border-2 p-[var(--space-3)] transition-colors motion-reduce:transition-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--role-text)] has-[:focus-visible]:ring-offset-2 ${
        checked ? 'border-[var(--role-line)] bg-[var(--role-soft)]' : 'border-[var(--calico-slate-200)] bg-[var(--card)]'
      } ${disabled ? 'bg-[var(--calico-slate-100)]' : 'cursor-pointer hover:border-[var(--role-line)]'}`}
    >
      <input type="radio" name="rebook-path" className="sr-only" checked={checked} disabled={disabled} onChange={onSelect} />
      <Icon className={`mt-0.5 size-5 shrink-0 ${disabled ? 'text-[var(--calico-body-muted)]' : 'text-[var(--role-text)]'}`} aria-hidden="true" />
      <span className="min-w-0">
        <span className={`block text-[length:var(--type-body-sm)] font-bold ${disabled ? 'text-[var(--calico-body-muted)]' : 'text-[var(--calico-ink)]'}`}>{title}</span>
        <span className="block text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{hint}</span>
      </span>
    </label>
  );
}

function Section({ title, children }) {
  return (
    <section className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]">
      <h2 className="mb-[var(--space-2)] text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{title}</h2>
      {children}
    </section>
  );
}

export default function RebookSession({ sessionId }) {
  const { t, formatCurrency, formatDateTime } = useI18n();
  const { user } = useAuth();
  const formatHour = useHourFormat();

  const [status, setStatus] = useState('loading'); // loading | ready | error | closed | done
  const [options, setOptions] = useState(null);
  const [replacedBy, setReplacedBy] = useState(null); // id of the session that already replaced this one
  const [version, setVersion] = useState(0);
  const [path, setPath] = useState(null); // one of PATHS: nothing is chosen for the student
  const [choice, setChoice] = useState({ day: null, minutes: null });
  const [picked, setPicked] = useState(null); // { tutor, start }
  const [sending, setSending] = useState(false);
  const [errorCode, setErrorCode] = useState(null);
  const [refunding, setRefunding] = useState(null); // the session, for the refund window
  const [refundFailed, setRefundFailed] = useState(false);

  useEffect(() => {
    let active = true;
    TutorConfirmationService.rebookOptions(sessionId).then((res) => {
      if (!active) return;
      if (res.success) setOptions(res);
      else setReplacedBy(res.rebookedToId);
      setStatus(res.success ? 'ready' : ['REBOOK_NOT_AVAILABLE', 'NOT_FOUND', 'FORBIDDEN'].includes(res.code) ? 'closed' : 'error');
    });
    return () => { active = false; };
  }, [sessionId, version]);

  const reload = () => {
    setStatus('loading');
    setPath(null);
    setVersion((v) => v + 1);
  };

  const choosePath = (id) => {
    setPath(id);
    setChoice({ day: null, minutes: null });
  };

  const hours = useMemo(() => {
    const slots = options?.slots ?? [];
    const own = options?.session?.tutor?.id;
    return { sameTutor: slotsWith(slots, (id) => id === own), other: slotsWith(slots, (id) => id !== own) };
  }, [options]);

  const pick = (tutor, start) => {
    setErrorCode(null);
    setPicked({ tutor, start: new Date(start) });
  };

  // Stable: the window sets its keyboard listener again when it changes.
  const closeDialog = useCallback(() => setPicked(null), []);

  const confirm = async () => {
    setSending(true);
    setErrorCode(null);
    const res = await TutorConfirmationService.rebook(sessionId, { tutorId: picked.tutor.id, startTimestamp: picked.start.toISOString() });
    setSending(false);
    if (!res.success) {
      setErrorCode(res.code);
      return;
    }
    setPicked(null);
    setReplacedBy(res.session.id);
    setStatus('done');
  };

  const openRefund = async () => {
    setRefundFailed(false);
    const session = await TutoringSessionService.getSessionById(sessionId).catch(() => null);
    if (session) setRefunding(session);
    else setRefundFailed(true);
  };

  const when = (value) => formatDateTime(value, {
    weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  });

  let content;
  if (status === 'loading') {
    content = <div className="flex justify-center py-[var(--space-6)]"><YarnLoader label={t(`${NS}.loading`)} /></div>;
  } else if (status === 'error') {
    content = (
      <Notice kind="error" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.retry')}</Button>}>
        {t(`${NS}.loadError`)}
      </Notice>
    );
  } else if (status === 'closed' || status === 'done') {
    content = (
      <div role="status" className="flex flex-col items-center gap-[var(--space-3)] rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-4)] text-center shadow-[var(--elev-1)]">
        {status === 'done' && <CalicoCat scene="success" move="cheer" />}
        <h2 className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{t(`${NS}.${status}.title`)}</h2>
        <p className="max-w-[var(--form-narrow)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t(`${NS}.${status}.body`)}</p>
        <Button asChild>
          <Link href={replacedBy ? routes.SESSION_DETAIL(replacedBy) : routes.HISTORY}>{t(`${NS}.${replacedBy ? 'seeNew' : 'seeSessions'}`)}</Link>
        </Button>
      </div>
    );
  } else {
    const { session, mode, sameTime, sameTimeUntil, tutors, refund } = options;
    const byPackage = mode === 'package';
    const possible = {
      sameTime: sameTime.length > 0,
      sameTutor: byPackage || hours.sameTutor.length > 0,
      other: hours.other.length > 0,
    };
    const nothing = !Object.values(possible).some(Boolean);
    const hintOf = (id) => {
      if (!possible[id]) return t(`${NS}.paths.${id}.none`, { tutor: session.tutor.name });
      if (id === 'sameTime' && sameTimeUntil) return t(`${NS}.paths.sameTime.until`, { when: when(sameTimeUntil) });
      return t(`${NS}.paths.${id}.hint`, { tutor: session.tutor.name });
    };
    const slots = path === 'sameTutor' || path === 'other' ? hours[path] : [];
    content = (
      <div className="flex flex-col gap-[var(--space-3)]">
        {session.reason && <Notice title={t(`${NS}.reason`, { tutor: session.tutor.name })}>{session.reason}</Notice>}

        <Section title={t(`${NS}.paths.title`)}>
          <div role="radiogroup" aria-label={t(`${NS}.paths.title`)} className="grid gap-[var(--space-2)] md:grid-cols-3">
            {PATHS.filter(({ id }) => !(byPackage && id === 'other')).map(({ id, Icon }) => (
              <PathOption
                key={id}
                Icon={Icon}
                title={t(`${NS}.paths.${id}.title`)}
                hint={hintOf(id)}
                checked={path === id}
                disabled={!possible[id]}
                onSelect={() => choosePath(id)}
              />
            ))}
          </div>
          {nothing && (
            <Notice
              kind="warning"
              className="mt-[var(--space-3)]"
              action={<Button asChild size="sm" variant="secondary"><Link href={routes.SEARCH_TUTORS}>{t(`${NS}.otherTime.search`)}</Link></Button>}
            >
              {t(`${NS}.otherTime.none`)}
            </Notice>
          )}
          {session.noResponse && !possible.sameTime && (
            <Notice
              className="mt-[var(--space-3)]"
              action={(
                <Button asChild size="sm" variant="secondary">
                  <a
                    href={buildWhatsAppLink(SUPPORT_CONFIG.contact.whatsappNumber, t(`${NS}.whatsapp.message`, { course: session.course.name, when: when(session.startTimestamp) }))}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle aria-hidden="true" />
                    {t(`${NS}.whatsapp.cta`)}
                  </a>
                </Button>
              )}
            >
              {t(`${NS}.whatsapp.body`)}
            </Notice>
          )}
        </Section>

        {path === 'sameTime' && (
          <Section title={t(`${NS}.sameTime.title`)}>
            <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
              {t(`${NS}.sameTime.hint`, { when: when(session.startTimestamp) })}
            </p>
            <ul className="mt-[var(--space-2)]">
              {sameTime.map((tutor) => (
                <li key={tutor.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--calico-slate-200)] py-[var(--space-2)]">
                  <div className="min-w-0">
                    <TutorChip tutorId={tutor.id} name={tutor.name} className="justify-start" />
                    <p className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
                      {tutor.samePayment ? t(`${NS}.sameTime.covered`) : t(`${NS}.sameTime.apart`, { price: formatCurrency(tutor.amount) })}
                    </p>
                  </div>
                  {tutor.samePayment ? (
                    <Button aria-label={t(`${NS}.chooseTutor`, { tutor: tutor.name })} onClick={() => pick(tutor, session.startTimestamp)}>
                      {t(`${NS}.choose`)}
                    </Button>
                  ) : (
                    <Button asChild variant="secondary">
                      <Link
                        aria-label={t(`${NS}.payApartWith`, { tutor: tutor.name })}
                        href={routes.BOOK_SESSION({
                          tutorId: tutor.id, courseId: session.course.id, start: session.startTimestamp, end: session.endTimestamp,
                          tutorName: tutor.name, course: session.course.name,
                        })}
                      >
                        {t(`${NS}.payApart`)}
                      </Link>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(path === 'sameTutor' || path === 'other') && (
        <Section title={t(`${NS}.paths.${path}.title`)}>
          {byPackage && (
            <Notice action={(
              <Button asChild size="sm"><Link href={routes.TUTOR_DETAIL(session.tutor.id, { courseId: session.course.id })}>{t(`${NS}.otherTime.packageCta`)}</Link></Button>
            )}
            >
              {t(`${NS}.otherTime.package`, { tutor: session.tutor.name })}
            </Notice>
          )}
          {!byPackage && (
            <>
              <p className="mb-[var(--space-3)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t(`${NS}.otherTime.${path}`, { tutor: session.tutor.name })}</p>
              <BookingCalendar slots={slots} choice={choice} onChoose={(change) => setChoice((prev) => ({ ...prev, ...change }))}>
                {(shown) => (
                  <ul className="mt-[var(--space-2)]">
                    {orderHours(shown, tutors, 'time').map((hour) => (
                      <HourTutors
                        key={hour.start.toISOString()}
                        label={formatHour(hour)}
                        tutors={hour.tutors}
                        courseId={session.course.id}
                        priceOf={() => null}
                        onBook={(tutor) => pick(tutor, hour.start)}
                      />
                    ))}
                  </ul>
                )}
              </BookingCalendar>
            </>
          )}
        </Section>
        )}

        {refund.available && (
          <Section title={t(`${NS}.refund.title`)}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-56 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
                {t(`${NS}.refund.body`, { amount: formatCurrency(refund.amount) })}
              </p>
              <Button variant="secondary" onClick={openRefund}>{t(`${NS}.refund.cta`)}</Button>
            </div>
            {refundFailed && <Notice kind="error" className="mt-[var(--space-2)]">{t(`${NS}.loadError`)}</Notice>}
          </Section>
        )}
      </div>
    );
  }

  const ready = status === 'ready';
  return (
    <main className="page-container min-h-screen" data-tone="student">
      <PageHeader
        back={{ href: routes.HISTORY, label: t(`${NS}.back`) }}
        title={t(`${NS}.title`)}
        subtitle={ready ? t(`${NS}.subtitle.${options.session.noResponse ? 'noResponse' : 'declined'}.${options.mode}`, {
          tutor: options.session.tutor.name, course: options.session.course.name, when: when(options.session.startTimestamp),
        }) : undefined}
      />
      {content}

      {picked && (
        <Dialog
          title={t(`${NS}.confirm.title`)}
          onClose={closeDialog}
          footer={(
            <>
              <Button variant="secondary" disabled={sending} onClick={closeDialog}>{t(`${NS}.confirm.back`)}</Button>
              <Button loading={sending} onClick={confirm}>{t(`${NS}.confirm.cta`)}</Button>
            </>
          )}
        >
          <p className="text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
            {t(`${NS}.confirm.body`, { course: options.session.course.name, tutor: picked.tutor.name, when: when(picked.start) })}
          </p>
          <p className="mt-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
            {t(`${NS}.confirm.note`, { tutor: picked.tutor.name })}
          </p>
          {errorCode && (
            <Notice kind="error" className="mt-[var(--space-2)]">
              {t(`${NS}.errors.${KNOWN_ERRORS.includes(errorCode) ? errorCode : 'generic'}`)}
            </Notice>
          )}
        </Dialog>
      )}
      {refunding && (
        <CancellationModal
          isOpen
          session={refunding}
          currentUser={user}
          onClose={() => setRefunding(null)}
          onCancellationSuccess={() => { setRefunding(null); reload(); }}
        />
      )}
    </main>
  );
}
