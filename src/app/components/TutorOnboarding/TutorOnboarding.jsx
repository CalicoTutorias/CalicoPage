'use client';

/**
 * First steps of a tutor, on the tutor home (plan F9.4): the videos, the rules
 * of Calico, courses, calendar, schedule, photo, description and payout key.
 * Opening a video or pressing "Entendido" checks it off; the rest are checked
 * off as they are done. It goes away once everything is done, and comes back
 * when an admin restarts the semester (plan F9.8). Until then it can be folded
 * into one line, and this browser remembers it until the next restart.
 *
 * When only the description is missing, the short notice of plan F8.4 is shown
 * instead of the whole list. Renders nothing while loading or if it fails.
 *
 * Preview (`routes.TUTOR_FIRST_STEPS_PREVIEW`): an admin sees the card as a tutor
 * on their first day. It neither reads nor saves anything of theirs.
 */

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, Eye, ListChecks, Play, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { CALICO_COMMISSION_PCT, TUTOR_SHARE_PCT } from '@/shared/payments/fees';
import { PACKAGE_TIER_RANGES, discountSplit } from '@/shared/payments/package-math';
import { TUTOR_PRICE_ABOVE_PERCENT, TUTOR_PRICE_BELOW_PERCENT } from '@/shared/payments/tutor-price';
import { TUTOR_CANCEL_NOTICE_HOURS } from '@/shared/sessions/cancellation';
import { NO_SHOW_COMMISSION_PCT } from '@/shared/sessions/no-show';
import { ONBOARDING_STEP, ONBOARDING_STEPS, ONBOARDING_VIDEOS, ONBOARDING_VIDEO_COVERS } from '@/shared/tutors/onboarding';
import { useAuth } from '../../context/SecureAuthContext';
import { TutorOnboardingService } from '../../services/core/TutorOnboardingService';
import { PROFILE_PHOTO_ANCHOR } from '../AvailabilityNudgeBanner/AvailabilityNudgeBanner';
import TutorBioNudge from '../TutorBioNudge/TutorBioNudge';

const isPreviewUrl = () => new URLSearchParams(window.location.search).get('vista') === 'primeros-pasos';

/** Every step missing, with the videos and the rules that a semester restart adds. */
const firstDay = (videos) => ({
  steps: ONBOARDING_STEPS.filter((id) => !(id in videos) || videos[id]).map((id) => ({ id, done: false })),
  calendarNeedsReconnect: false,
  restartedAt: 'preview',
});

const FOLDED_KEY = 'calico_tutor_onboarding_folded';

// The description and the payout key are edited in the same profile form.
const EDIT_PROFILE = `${routes.PROFILE}#${routes.TUTOR_ABOUT_ANCHOR}`;

const STEP_HREF = {
  [ONBOARDING_STEP.COURSES]: routes.TUTOR_COURSES,
  [ONBOARDING_STEP.CALENDAR]: routes.TUTOR_DISPONIBILIDAD,
  [ONBOARDING_STEP.AVAILABILITY]: routes.TUTOR_DISPONIBILIDAD,
  [ONBOARDING_STEP.PHOTO]: `${routes.PROFILE}#${PROFILE_PHOTO_ANCHOR}`,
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

// Folded until the next restart: the value is the restart it was folded in.
const foldedValue = (restartedAt) => (restartedAt ? String(restartedAt) : '1');

// localStorage throws in some private windows; the card must not break there.
function readFolded(restartedAt) {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === foldedValue(restartedAt);
  } catch {
    return false;
  }
}

function saveFolded(folded, restartedAt) {
  try {
    if (folded) window.localStorage.setItem(FOLDED_KEY, foldedValue(restartedAt));
    else window.localStorage.removeItem(FOLDED_KEY);
  } catch {
    // Not remembered: it opens again on the next visit.
  }
}

function StepAction({ step, textKey, videoUrl, busy, onCheck }) {
  const { t } = useI18n();
  const className = 'self-start ml-10 sm:ml-0 sm:self-center shrink-0';

  if (videoUrl) {
    return (
      <Button asChild variant="tutor" size="sm" className={className}>
        <a href={videoUrl} target="_blank" rel="noopener noreferrer" onClick={() => onCheck(step.id)}>
          <PlayCircle className="w-4 h-4" aria-hidden="true" />
          {t(`${textKey}.cta`)}
        </a>
      </Button>
    );
  }
  if (step.id === ONBOARDING_STEP.RULES) {
    return (
      <Button type="button" variant="tutor" size="sm" className={`${className} sm:self-start`} disabled={busy} onClick={() => onCheck(step.id)}>
        <Check className="w-4 h-4" aria-hidden="true" />
        {t(`${textKey}.cta`)}
      </Button>
    );
  }
  return (
    <Button asChild variant="tutor" size="sm" className={className}>
      <Link href={STEP_HREF[step.id]}>
        {t(`${textKey}.cta`)}
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </Link>
    </Button>
  );
}

/** The video's cover. The button beside it is the accessible link, so this one is for the mouse and touch only. */
function VideoCover({ step, videoUrl, onCheck }) {
  const cover = ONBOARDING_VIDEO_COVERS[step.id];
  if (!videoUrl || !cover) return null;
  return (
    <a
      href={videoUrl}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={-1}
      aria-hidden="true"
      onClick={() => onCheck(step.id)}
      className="group relative mt-3 block aspect-video w-80 max-w-full overflow-hidden rounded-xl border border-[var(--calico-blue-tutor-soft)] shadow-sm"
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

function Step({ number, step, textKey, videoUrl, busy, onCheck }) {
  const { t } = useI18n();

  if (step.done) {
    return (
      <li className="flex items-center gap-3 py-3">
        <span className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--calico-green-success)] text-white">
          <Check className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="text-sm text-[var(--calico-slate-500)]">{t(`${textKey}.title`)}</span>
        <span className="sr-only">{t('tutorHome.onboarding.done')}</span>
        {videoUrl && (
          <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm font-medium text-[var(--calico-blue-tutor)] hover:underline">
            {t('tutorHome.onboarding.watchAgain')}
          </a>
        )}
      </li>
    );
  }

  return (
    <li className="flex flex-col sm:flex-row sm:items-center gap-3 py-3">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <span
          aria-hidden="true"
          className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--calico-blue-tutor)] text-[var(--calico-blue-tutor)] text-sm font-semibold"
        >
          {number}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--calico-slate-900)] leading-7">{t(`${textKey}.title`)}</p>
          <p className="text-sm text-[var(--calico-slate-500)] leading-relaxed">{t(`${textKey}.body`)}</p>
          <VideoCover step={step} videoUrl={videoUrl} onCheck={onCheck} />
          {step.id === ONBOARDING_STEP.RULES && (
            <ul className="mt-2 list-disc pl-5 flex flex-col gap-1.5 text-sm text-[var(--calico-slate-700)] leading-relaxed">
              {RULES.map(([key, vars]) => <li key={key}>{t(key, vars)}</li>)}
            </ul>
          )}
        </div>
      </div>
      <StepAction step={step} textKey={textKey} videoUrl={videoUrl} busy={busy} onCheck={onCheck} />
    </li>
  );
}

export default function TutorOnboarding({ className = '', videos = ONBOARDING_VIDEOS }) {
  const { t } = useI18n();
  const isAdmin = Boolean(useAuth().user?.isAdmin);
  const id = useId();
  const [preview, setPreview] = useState(false);
  const [onboarding, setOnboarding] = useState(null);
  const [folded, setFolded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const cardRef = useRef(null);
  const loaded = onboarding !== null;

  // The card arrives after the page: a link to it has to scroll by itself.
  useEffect(() => {
    if (loaded && window.location.hash === `#${routes.TUTOR_FIRST_STEPS_ANCHOR}`) {
      cardRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [loaded]);

  const check = async (item) => {
    if (preview) {
      setOnboarding((prev) => ({
        ...prev,
        steps: prev.steps.map((step) => (step.id === item ? { ...step, done: true } : step)),
      }));
      return;
    }
    setBusy(true);
    setFailed(false);
    const result = await TutorOnboardingService.check(item).catch(() => null);
    setBusy(false);
    if (!result) {
      setFailed(true);
      return;
    }
    setOnboarding(result);
    // It may have been the last thing hiding them: refreshes the red notice.
    window.dispatchEvent(new Event('availability-updated'));
  };

  useEffect(() => {
    let cancelled = false;
    const inPreview = isAdmin && isPreviewUrl();
    (inPreview ? Promise.resolve(firstDay(videos)) : TutorOnboardingService.getMine())
      .then((result) => {
        if (cancelled || !result) return;
        setPreview(inPreview);
        setFolded(!inPreview && readFolded(result.restartedAt));
        setOnboarding(result);
      })
      .catch((err) => console.error('Error loading the first steps:', err));
    return () => {
      cancelled = true;
    };
  }, [isAdmin, videos]);

  if (!onboarding) return null;

  const { steps, calendarNeedsReconnect } = onboarding;
  const missing = steps.filter((step) => !step.done);
  if (missing.length === 0) return null;
  if (missing.length === 1 && missing[0].id === ONBOARDING_STEP.BIO) {
    return <TutorBioNudge bio="" className={className} />;
  }

  const doneCount = steps.length - missing.length;

  const toggle = () => {
    if (!preview) saveFolded(!folded, onboarding.restartedAt);
    setFolded(!folded);
  };

  return (
    <section
      ref={cardRef}
      id={routes.TUTOR_FIRST_STEPS_ANCHOR}
      aria-labelledby={`${id}-title`}
      className={`scroll-mt-24 rounded-2xl border border-[var(--calico-blue-tutor-soft)] bg-white/95 shadow-sm px-4 py-4 sm:px-6 sm:py-5 ${className}`}
    >
      {preview && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded-xl bg-[var(--calico-blue-tutor-soft)] px-4 py-3 text-sm text-[var(--calico-slate-900)]">
          <Eye className="w-4 h-4 mt-0.5 flex-shrink-0 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
          {t('tutorHome.onboarding.preview')}
        </p>
      )}
      <div className="flex items-start gap-3">
        <span className="flex-shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-full bg-[var(--calico-blue-tutor-soft)] text-[var(--calico-blue-tutor)]">
          <ListChecks className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 id={`${id}-title`} className="text-base sm:text-lg font-bold text-[var(--calico-slate-900)] leading-snug">
            {t('tutorHome.onboarding.title')}
          </h2>
          <p className="text-sm font-medium text-[var(--calico-blue-tutor)]">
            {t('tutorHome.onboarding.progress', { done: doneCount, total: steps.length })}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-[var(--calico-slate-500)] hover:bg-[var(--calico-blue-tutor-soft)] hover:text-[var(--calico-blue-tutor)]"
          onClick={toggle}
          aria-expanded={!folded}
          aria-controls={`${id}-steps`}
          aria-label={t(folded ? 'tutorHome.onboarding.show' : 'tutorHome.onboarding.hide')}
        >
          <ChevronDown className={`w-5 h-5 transition-transform ${folded ? '' : 'rotate-180'}`} aria-hidden="true" />
        </Button>
      </div>

      <div id={`${id}-steps`} hidden={folded}>
        <p className="text-sm text-[var(--calico-slate-500)] mt-3 leading-relaxed">{t('tutorHome.onboarding.subtitle')}</p>
        {/* Before the first semester restart there is no rules step to say it. */}
        {!onboarding.restartedAt && (
          <p className="text-sm text-[var(--calico-slate-500)] mt-1 leading-relaxed">{t('tutorHome.onboarding.camera.body')}</p>
        )}
        <ol className="mt-2 divide-y divide-[var(--calico-slate-100)]">
          {steps.map((step, index) => (
            <Step
              key={step.id}
              number={index + 1}
              step={step}
              videoUrl={videos[step.id]}
              busy={busy}
              onCheck={check}
              textKey={
                step.id === ONBOARDING_STEP.CALENDAR && calendarNeedsReconnect
                  ? 'tutorHome.onboarding.reconnect'
                  : `tutorHome.onboarding.steps.${step.id}`
              }
            />
          ))}
        </ol>
        {failed && <p role="alert" className="mt-2 text-sm text-[var(--calico-danger-strong)]">{t('tutorHome.onboarding.checkError')}</p>}
      </div>
    </section>
  );
}
