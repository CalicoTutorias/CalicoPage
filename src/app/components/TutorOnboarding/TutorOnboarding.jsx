'use client';

/**
 * First steps of a tutor, on the tutor home (plan F9.4): the videos, the rules
 * of Calico, courses, calendar, schedule, photo, description and payout key.
 * The missing ones come first, with one open at a time: the next to do. Opening
 * a video or pressing "Entendido" checks it off; the rest are checked off as
 * they are done. TutorHome decides when this is shown (firstStepsState).
 *
 * NewStepCard is the small version for a step added after the tutor finished.
 */

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, Circle, Eye, Play, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { isHiddenForAvailability, isHiddenFromStudents } from '@/shared/availability/listing-visibility';
import { CALICO_COMMISSION_PCT, TUTOR_SHARE_PCT } from '@/shared/payments/fees';
import { PACKAGE_TIER_RANGES, discountSplit } from '@/shared/payments/package-math';
import { TUTOR_PRICE_ABOVE_PERCENT, TUTOR_PRICE_BELOW_PERCENT } from '@/shared/payments/tutor-price';
import { TUTOR_CANCEL_NOTICE_HOURS } from '@/shared/sessions/cancellation';
import { NO_SHOW_COMMISSION_PCT } from '@/shared/sessions/no-show';
import {
  ONBOARDING_STEP, ONBOARDING_STEPS, ONBOARDING_STEP_INFO, ONBOARDING_VIDEOS, ONBOARDING_VIDEO_COVERS,
} from '@/shared/tutors/onboarding';
import { TutorOnboardingService } from '../../services/core/TutorOnboardingService';
import { hiddenText } from '../TutorHome/hiddenReasons';

/** Every step missing, with the videos and the rules that a semester restart adds: the admin's preview. */
export const firstDay = (videos = ONBOARDING_VIDEOS) => ({
  steps: ONBOARDING_STEPS.filter((id) => !(id in videos) || videos[id]).map((id) => ({ id, done: false })),
  calendarNeedsReconnect: false,
  restartedAt: 'preview',
});

// The description and the payout key are edited in the same profile form.
const EDIT_PROFILE = `${routes.PROFILE}#${routes.TUTOR_ABOUT_ANCHOR}`;

const STEP_HREF = {
  [ONBOARDING_STEP.COURSES]: routes.TUTOR_COURSES,
  [ONBOARDING_STEP.CALENDAR]: routes.TUTOR_DISPONIBILIDAD,
  [ONBOARDING_STEP.AVAILABILITY]: routes.TUTOR_DISPONIBILIDAD,
  [ONBOARDING_STEP.PHOTO]: `${routes.PROFILE}#${routes.PROFILE_PHOTO_ANCHOR}`,
  [ONBOARDING_STEP.BIO]: EDIT_PROFILE,
  [ONBOARDING_STEP.PAYOUT_KEY]: EDIT_PROFILE,
};

const [TIER_1, TIER_2, TIER_3] = PACKAGE_TIER_RANGES;

/** What is new or easy to miss, with the figures the server charges with. */
const RULE_KEY = 'tutorHome.onboarding.steps.rules.items';
const RULES = [
  [`${RULE_KEY}.price`, { below: TUTOR_PRICE_BELOW_PERCENT, above: TUTOR_PRICE_ABOVE_PERCENT, share: TUTOR_SHARE_PCT }],
  [`${RULE_KEY}.firstSession`],
  [`${RULE_KEY}.packages`, {
    d1: TIER_1.discountPercent, h1: TIER_1.minHours,
    d2: TIER_2.discountPercent, h2: TIER_2.minHours,
    d3: TIER_3.discountPercent, h3: TIER_3.minHours,
    calico: discountSplit(TIER_3).calicoPercent,
  }],
  [`${RULE_KEY}.cancel`, { hours: TUTOR_CANCEL_NOTICE_HOURS, noShow: NO_SHOW_COMMISSION_PCT, normal: CALICO_COMMISSION_PCT }],
  // Also on the screen before applying (/home/apply-tutor).
  ['tutorHome.onboarding.camera.body'],
];

/** The same three explanations as "¿Cómo funciona?" in Disponibilidad (calendarHelp). */
const HOURS_HELP = ['hours', 'google', 'updates'];

const stepTextKey = (id, needsReconnect) => (
  id === ONBOARDING_STEP.CALENDAR && needsReconnect
    ? 'tutorHome.onboarding.reconnect'
    : `tutorHome.onboarding.steps.${id}`
);

function StepAction({ id, textKey, videoUrl, busy, onCheck }) {
  const { t } = useI18n();

  if (videoUrl) {
    return (
      <Button asChild size="sm">
        <a href={videoUrl} target="_blank" rel="noopener noreferrer" onClick={() => onCheck(id)}>
          <PlayCircle aria-hidden="true" />
          {t(`${textKey}.cta`)}
        </a>
      </Button>
    );
  }
  if (id === ONBOARDING_STEP.RULES) {
    return (
      <Button type="button" size="sm" loading={busy} onClick={() => onCheck(id)}>
        <Check aria-hidden="true" />
        {t(`${textKey}.cta`)}
      </Button>
    );
  }
  return (
    <Button asChild size="sm">
      <Link href={STEP_HREF[id]}>
        {t(`${textKey}.cta`)}
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}

/** The video's cover. The button beside it is the accessible link, so this one is for the mouse and touch only. */
function VideoCover({ id, videoUrl, onCheck }) {
  const cover = ONBOARDING_VIDEO_COVERS[id];
  if (!videoUrl || !cover) return null;
  return (
    <a
      href={videoUrl}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={-1}
      aria-hidden="true"
      onClick={() => onCheck(id)}
      className="group relative mt-3 block aspect-video w-80 max-w-full overflow-hidden rounded-xl border border-[var(--calico-slate-200)]"
    >
      <Image src={cover} alt="" fill sizes="320px" className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-105" />
      {/* At the bottom, where the covers have no text. */}
      <span className="absolute inset-x-0 bottom-3 flex justify-center">
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[var(--calico-blue-tutor)] text-white shadow-md transition-transform duration-300 motion-safe:group-hover:scale-110">
          <Play className="w-4 h-4 fill-current" />
        </span>
      </span>
    </a>
  );
}

/** What a step asks for and its button. */
function StepBody({ id, textKey, videoUrl, busy, onCheck }) {
  const { t } = useI18n();
  return (
    <>
      <p>{t(`${textKey}.body`)}</p>
      <VideoCover id={id} videoUrl={videoUrl} onCheck={onCheck} />
      {id === ONBOARDING_STEP.RULES && (
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
          {RULES.map(([key, vars]) => <li key={key}>{t(key, vars)}</li>)}
        </ul>
      )}
      {id === ONBOARDING_STEP.AVAILABILITY && (
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
          {HOURS_HELP.map((name) => (
            <li key={name}>
              <strong className="font-semibold text-[var(--calico-ink)]">{t(`${textKey}.help.${name}.title`)}.</strong>{' '}
              {t(`${textKey}.help.${name}.body`)}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">
        <StepAction id={id} textKey={textKey} videoUrl={videoUrl} busy={busy} onCheck={onCheck} />
      </div>
    </>
  );
}

const CARD = 'rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]';
const BODY_TEXT = 'text-[length:var(--type-label)] leading-[var(--leading-normal)] text-[var(--calico-body-muted)]';

/** Checks a step off on the server. `onChange` gets the steps as they are now. */
function useCheck(onChange) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const check = async (item) => {
    setBusy(true);
    setFailed(false);
    const result = await TutorOnboardingService.check(item).catch(() => null);
    setBusy(false);
    if (!result) {
      setFailed(true);
      return;
    }
    onChange(result);
    // It may have been the last thing hiding them: the dot on "Inicio" is worked out again.
    window.dispatchEvent(new Event('availability-updated'));
  };
  return { busy, failed, check };
}

function CheckError() {
  const { t } = useI18n();
  return <p role="alert" className="mt-2 text-[length:var(--type-label)] text-[var(--calico-danger-strong)]">{t('tutorHome.onboarding.checkError')}</p>;
}

/**
 * @param {object} props
 * @param {object} props.onboarding steps, calendarNeedsReconnect, restartedAt
 * @param {object|null} [props.availability] to say why students do not find them
 * @param {(onboarding: object) => void} props.onChange the steps after checking one off
 * @param {boolean} [props.preview] an admin looking at it as a new tutor: saves nothing
 */
export default function TutorOnboarding({
  onboarding, availability = null, onChange, preview = false, videos = ONBOARDING_VIDEOS, className = '',
}) {
  const { t, locale } = useI18n();
  const baseId = useId();
  const [chosen, setChosen] = useState(null);
  const saved = useCheck(onChange);
  const cardRef = useRef(null);
  const openRef = useRef(null);

  const { steps, calendarNeedsReconnect, restartedAt } = onboarding;
  const missing = steps.filter((step) => !step.done).map((step) => step.id);
  const done = steps.filter((step) => step.done).map((step) => step.id);
  const open = missing.includes(chosen) ? chosen : missing[0];

  // The card arrives after the page: a link to it has to scroll by itself.
  useEffect(() => {
    if (window.location.hash === `#${routes.TUTOR_FIRST_STEPS_ANCHOR}`) {
      cardRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }, []);

  // The button that was pressed goes away with its step: the keyboard moves on to the next one.
  const doneBefore = useRef(done.length);
  useEffect(() => {
    if (done.length > doneBefore.current) openRef.current?.focus({ preventScroll: true });
    doneBefore.current = done.length;
  }, [done.length]);

  const check = preview
    ? (item) => onChange({ ...onboarding, steps: steps.map((s) => (s.id === item ? { ...s, done: true } : s)) })
    : saved.check;

  const hidden = !preview && isHiddenFromStudents(availability);
  // Published hours, but too few: no step below says it.
  const needsMoreHours = hidden && isHiddenForAvailability(availability) && done.includes(ONBOARDING_STEP.AVAILABILITY);

  return (
    <section
      ref={cardRef}
      id={routes.TUTOR_FIRST_STEPS_ANCHOR}
      aria-labelledby={`${baseId}-title`}
      className={`scroll-mt-24 ${CARD} ${className}`}
    >
      {preview && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded-[var(--radius-md)] bg-[var(--role-soft)] px-4 py-3 text-[length:var(--type-label)] text-[var(--calico-ink)]">
          <Eye className="mt-0.5 size-4 shrink-0 text-[var(--role-text)]" aria-hidden="true" />
          {t('tutorHome.onboarding.preview')}
        </p>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={`${baseId}-title`} className="text-xl font-bold text-[var(--calico-ink)]">{t('tutorHome.onboarding.title')}</h2>
        <p className="text-[length:var(--type-label)] font-semibold text-[var(--role-text)]">
          {t('tutorHome.onboarding.progress', { done: done.length, total: steps.length })}
        </p>
      </div>
      <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--calico-slate-100)]">
        <div
          className="h-full rounded-full bg-[var(--role-solid)] transition-[width] duration-[var(--duration-slow)] motion-reduce:transition-none"
          style={{ width: `${(done.length / steps.length) * 100}%` }}
        />
      </div>
      <p className={`mt-3 ${BODY_TEXT}`}>
        {hidden ? hiddenText(availability, t, locale) : t('tutorHome.onboarding.subtitle')}
        {needsMoreHours && (
          <>
            {' '}
            <Button asChild variant="link"><Link href={routes.TUTOR_DISPONIBILIDAD}>{t('availability.nudge.addHours')}</Link></Button>
          </>
        )}
      </p>

      <ol className="mt-2 divide-y divide-[var(--calico-slate-200)]">
        {missing.map((id) => {
          const textKey = stepTextKey(id, calendarNeedsReconnect);
          const isOpen = id === open;
          return (
            <li key={id}>
              <h3>
                {/* A whole row that opens, not a Button. One is always open, so the open one cannot be closed. */}
                {/* eslint-disable-next-line no-restricted-syntax -- the header of a step that opens */}
                <button
                  ref={isOpen ? openRef : undefined}
                  type="button"
                  aria-expanded={isOpen}
                  aria-disabled={isOpen || undefined}
                  aria-controls={`${baseId}-${id}`}
                  onClick={() => setChosen(id)}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-sm)] py-2 text-left text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)] ${isOpen ? 'cursor-default' : 'cursor-pointer hover:text-[var(--role-text)]'}`}
                >
                  <Circle className={`size-5 shrink-0 ${isOpen ? 'text-[var(--role-text)]' : 'text-[var(--calico-slate-400)]'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {t(`${textKey}.title`)}
                    {ONBOARDING_STEP_INFO[id]?.required === false && (
                      <span className="font-normal text-[var(--calico-body-muted)]"> · {t('tutorHome.onboarding.optional')}</span>
                    )}
                  </span>
                  {!isOpen && <ChevronDown className="size-4 shrink-0 text-[var(--calico-slate-400)]" aria-hidden="true" />}
                </button>
              </h3>
              <div id={`${baseId}-${id}`} hidden={!isOpen} className={`pb-4 pl-8 ${BODY_TEXT}`}>
                {isOpen && <StepBody id={id} textKey={textKey} videoUrl={videos[id]} busy={saved.busy} onCheck={check} />}
              </div>
            </li>
          );
        })}
      </ol>
      {saved.failed && <CheckError />}
      {/* Before the first semester restart there is no rules step to say it. */}
      {!restartedAt && <p className={`border-t border-[var(--calico-slate-200)] py-3 ${BODY_TEXT}`}>{t('tutorHome.onboarding.camera.body')}</p>}

      {done.length > 0 && (
        <details className="border-t border-[var(--calico-slate-200)] pt-3">
          <summary className="cursor-pointer text-[length:var(--type-label)] font-semibold text-[var(--role-text)]">
            {t('tutorHome.onboarding.doneSteps', { count: done.length })}
          </summary>
          <ul className={`mt-1 ${BODY_TEXT}`}>
            {done.map((id) => (
              <li key={id} className="flex items-center gap-3 py-1.5">
                <Check className="size-4 shrink-0 text-[var(--calico-green-success-text)]" aria-hidden="true" />
                {t(`tutorHome.onboarding.steps.${id}.title`)}
                {videos[id] && (
                  <Button asChild variant="link" className="ml-auto">
                    <a href={videos[id]} target="_blank" rel="noopener noreferrer">{t('tutorHome.onboarding.watchAgain')}</a>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** One required step that did not exist when the tutor finished theirs, with its last day if it has one. */
export function NewStepCard({ id, dueBy = ONBOARDING_STEP_INFO[id]?.dueBy, onChange, videos = ONBOARDING_VIDEOS, className = '' }) {
  const { t, formatDate } = useI18n();
  const titleId = useId();
  const { busy, failed, check } = useCheck(onChange);
  const textKey = stepTextKey(id, false);
  return (
    <section aria-labelledby={titleId} className={`${CARD} ${className}`}>
      <p className="text-[length:var(--type-caption)] font-semibold text-[var(--role-text)]">
        {dueBy
          // Noon in Bogotá: the same day wherever the browser is.
          ? t('tutorHome.onboarding.newStepBy', { date: formatDate(`${dueBy}T12:00:00-05:00`, { day: 'numeric', month: 'long' }) })
          : t('tutorHome.onboarding.newStep')}
      </p>
      <h2 id={titleId} className="text-[length:var(--type-body)] font-bold text-[var(--calico-ink)]">{t(`${textKey}.title`)}</h2>
      <div className={`mt-1 ${BODY_TEXT}`}>
        <StepBody id={id} textKey={textKey} videoUrl={videos[id]} busy={busy} onCheck={check} />
      </div>
      {failed && <CheckError />}
    </section>
  );
}
