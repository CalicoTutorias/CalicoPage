/**
 * First steps of an approved tutor (plan F9.4): the videos and the rules of
 * Calico, and what they still have to set up so students can find them, book
 * them and Calico can pay them. The server decides which ones are done
 * (tutor-onboarding.service); the tutor home shows the missing ones in this order.
 *
 * Every semester an admin restarts them for all the tutors (plan F9.8): their
 * published hours are deleted and the checks below count again from zero.
 *
 * Pure module: no Prisma, no React.
 */

export const ONBOARDING_STEP = Object.freeze({
  HOW_TO_USE: 'howToUse',
  PRINCIPLES: 'principles',
  RULES: 'rules',
  COURSES: 'courses',
  CALENDAR: 'calendar',
  AVAILABILITY: 'availability',
  PHOTO: 'photo',
  BIO: 'bio',
  PAYOUT_KEY: 'payoutKey',
});

export const ONBOARDING_STEPS = Object.freeze(Object.values(ONBOARDING_STEP));

/** The day the first steps went live: a step from then is not a new one. */
const FIRST_STEPS_SINCE = '2026-12-22';

/**
 * What each step asks for. TO ADD A STEP: its id above, its line here with the
 * day it goes live, its texts in `tutorHome.onboarding.steps`, and how the
 * server knows it is done (tutor-onboarding.service).
 *   - required: without it the tutor home shows only the first steps.
 *   - since:    a required step newer than the last semester restart is a small
 *               card on the home of whoever already finished the rest.
 *   - dueBy:    optional last day (YYYY-MM-DD) that the small card mentions.
 * A new one in ONBOARDING_CHECKS also takes tutors out of the students' search
 * until they do it (semester-restart.repository).
 */
export const ONBOARDING_STEP_INFO = Object.freeze({
  [ONBOARDING_STEP.HOW_TO_USE]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.PRINCIPLES]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.RULES]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.COURSES]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.CALENDAR]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.AVAILABILITY]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.PHOTO]: { required: true, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.BIO]: { required: false, since: FIRST_STEPS_SINCE },
  [ONBOARDING_STEP.PAYOUT_KEY]: { required: true, since: FIRST_STEPS_SINCE },
});

/** What a tutor can lose after finishing: the hours run out, Google disconnects. */
const CAN_LAPSE = [ONBOARDING_STEP.CALENDAR, ONBOARDING_STEP.AVAILABILITY];

/**
 * What the tutor home shows of the first steps.
 *
 * @param {{ steps: Array<{ id: string, done: boolean }>, restartedAt?: string|Date|null }|null} onboarding
 * @param {{ held?: number|null, info?: object }} [options] `held`: sessions the
 *   tutor has given; null when it is not known, and then they get the benefit
 *   of the doubt.
 * @returns {{ inFirstSteps: boolean, lapsed: string[], newSteps: string[], recommended: string[] }}
 *   `inFirstSteps`: the home is only the first steps. When it is not, `lapsed`
 *   is what a tutor who already gave sessions lost, `newSteps` the ones added
 *   after they finished, and `recommended` the optional ones they are missing.
 */
export function firstStepsState(onboarding, { held = null, info = ONBOARDING_STEP_INFO } = {}) {
  const missing = (onboarding?.steps ?? []).filter((step) => !step.done).map((step) => step.id);
  const isRequired = (id) => info[id]?.required !== false;
  const lastRestart = new Date(onboarding?.restartedAt ?? FIRST_STEPS_SINCE).getTime();
  const isNew = (id) => new Date(info[id]?.since ?? FIRST_STEPS_SINCE).getTime() > lastRestart;

  const usual = missing.filter((id) => isRequired(id) && !isNew(id));
  const onlyLapsed = held !== 0 && usual.every((id) => CAN_LAPSE.includes(id));
  const inFirstSteps = usual.length > 0 && !onlyLapsed;
  return {
    inFirstSteps,
    lapsed: inFirstSteps ? [] : usual,
    newSteps: inFirstSteps ? [] : missing.filter((id) => isRequired(id) && isNew(id)),
    recommended: missing.filter((id) => !isRequired(id)),
  };
}

/** Whether something the tutor has to do is missing: the dot on "Inicio". */
export function missesRequiredStep(onboarding, info = ONBOARDING_STEP_INFO) {
  return (onboarding?.steps ?? []).some((step) => !step.done && info[step.id]?.required !== false);
}

/**
 * WHERE THE VIDEOS GO: one link per video, here and nowhere else. Calico's own
 * are on Google Drive, shared with anyone who has the link.
 *   - howToUse:   how to use the page: connect the calendar or write the
 *                 schedule, set up the profile, accept a session, get paid.
 *   - principles: Calico's principles: how a session is given.
 * A null link is not shown and is not a step.
 */
export const ONBOARDING_VIDEOS = Object.freeze({
  howToUse: 'https://drive.google.com/file/d/1hV3OrSdLnCp2dTcwvvIUpnzXz8DfVdS0/view?usp=sharing',
  principles: 'https://drive.google.com/file/d/19Z6DZwXEnEleNIp6lN8ZXB6JWPWjRlq7/view?usp=sharing',
});

/** Cover shown on the step, for the videos that have one (files in /public). */
export const ONBOARDING_VIDEO_COVERS = Object.freeze({
  howToUse: '/onboarding/como-usar-la-pagina.webp',
  principles: '/onboarding/principios.webp',
});

/**
 * Steps the tutor checks off by hand (opening the video, "Entendido"). The rest
 * come from their data. They exist only since the first semester restart: before
 * it, no tutor sees them. After a restart nobody shows in the students' search
 * without all of these.
 */
export const ONBOARDING_CHECKS = Object.freeze([
  ...Object.keys(ONBOARDING_VIDEOS).filter((id) => ONBOARDING_VIDEOS[id]),
  ONBOARDING_STEP.RULES,
]);

export const isOnboardingCheck = (item) => ONBOARDING_CHECKS.includes(item);

/** Whether each check was done since the last semester restart. */
export function checksDoneSince(checks, restartedAt) {
  const since = new Date(restartedAt).getTime();
  const done = new Set(
    (checks ?? []).filter((c) => new Date(c.doneAt).getTime() >= since).map((c) => c.item),
  );
  return Object.fromEntries(ONBOARDING_CHECKS.map((item) => [item, done.has(item)]));
}
