'use client';

/**
 * First steps of a tutor, on the tutor home (plan F9.4): courses, calendar,
 * schedule, photo, description and payout key, each one checked off as it is
 * done, and the camera rule. It goes away once everything is done; until then it can be folded into
 * one line, and this browser remembers it.
 *
 * When only the description is missing, the short notice of plan F8.4 is shown
 * instead of the whole list. Renders nothing while loading or if it fails.
 */

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, ListChecks, PlayCircle, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { ONBOARDING_STEP, ONBOARDING_VIDEOS } from '@/shared/tutors/onboarding';
import { TutorOnboardingService } from '../../services/core/TutorOnboardingService';
import { PROFILE_PHOTO_ANCHOR } from '../AvailabilityNudgeBanner/AvailabilityNudgeBanner';
import TutorBioNudge from '../TutorBioNudge/TutorBioNudge';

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

// localStorage throws in some private windows; the card must not break there.
function readFolded() {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveFolded(folded) {
  try {
    if (folded) window.localStorage.setItem(FOLDED_KEY, '1');
    else window.localStorage.removeItem(FOLDED_KEY);
  } catch {
    // Not remembered: it opens again on the next visit.
  }
}

function Step({ number, step, textKey }) {
  const { t } = useI18n();

  if (step.done) {
    return (
      <li className="flex items-center gap-3 py-3">
        <span className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--calico-green-success)] text-white">
          <Check className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="text-sm text-[var(--calico-slate-500)]">{t(`${textKey}.title`)}</span>
        <span className="sr-only">{t('tutorHome.onboarding.done')}</span>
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
        </div>
      </div>
      <Button asChild variant="tutor" size="sm" className="self-start ml-10 sm:ml-0 sm:self-center shrink-0">
        <Link href={STEP_HREF[step.id]}>
          {t(`${textKey}.cta`)}
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </Button>
    </li>
  );
}

export default function TutorOnboarding({ className = '', videos = ONBOARDING_VIDEOS }) {
  const { t } = useI18n();
  const id = useId();
  const [onboarding, setOnboarding] = useState(null);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    TutorOnboardingService.getMine()
      .then((result) => {
        if (cancelled || !result) return;
        setFolded(readFolded());
        setOnboarding(result);
      })
      .catch((err) => console.error('Error loading the first steps:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!onboarding) return null;

  const { steps, calendarNeedsReconnect } = onboarding;
  const missing = steps.filter((step) => !step.done);
  if (missing.length === 0) return null;
  if (missing.length === 1 && missing[0].id === ONBOARDING_STEP.BIO) {
    return <TutorBioNudge bio="" className={className} />;
  }

  const doneCount = steps.length - missing.length;
  const videoLinks = Object.entries(videos).filter(([, url]) => Boolean(url));

  const toggle = () => {
    saveFolded(!folded);
    setFolded(!folded);
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`rounded-2xl border border-[var(--calico-blue-tutor-soft)] bg-white/95 shadow-sm px-4 py-4 sm:px-6 sm:py-5 ${className}`}
    >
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
        <ol className="mt-2 divide-y divide-[var(--calico-slate-100)]">
          {steps.map((step, index) => (
            <Step
              key={step.id}
              number={index + 1}
              step={step}
              textKey={
                step.id === ONBOARDING_STEP.CALENDAR && calendarNeedsReconnect
                  ? 'tutorHome.onboarding.reconnect'
                  : `tutorHome.onboarding.steps.${step.id}`
              }
            />
          ))}
        </ol>

        <div className="mt-3 flex items-start gap-3 rounded-xl bg-[var(--calico-blue-tutor-soft)] px-4 py-3">
          <Video className="w-5 h-5 mt-0.5 flex-shrink-0 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--calico-slate-900)]">{t('tutorHome.onboarding.camera.title')}</p>
            <p className="text-sm text-[var(--calico-slate-500)] leading-relaxed">{t('tutorHome.onboarding.camera.body')}</p>
          </div>
        </div>

        {videoLinks.length > 0 && (
          <div className="mt-3 pt-4 border-t border-[var(--calico-slate-100)]">
            <p className="text-sm font-semibold text-[var(--calico-slate-900)]">{t('tutorHome.onboarding.videos.title')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {videoLinks.map(([key, url]) => (
                <Button key={key} asChild variant="outline" size="sm">
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    <PlayCircle className="w-4 h-4" aria-hidden="true" />
                    {t(`tutorHome.onboarding.videos.${key}`)}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
