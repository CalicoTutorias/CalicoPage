/**
 * First steps of an approved tutor (plan F9.4): the videos and the rules of
 * Calico, and what they still have to set up so students can find them, book
 * them and Calico can pay them. The server decides which ones are done
 * (tutor-onboarding.service); the tutor home shows them in this order.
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

/**
 * WHERE THE VIDEOS GO: one link per video, here and nowhere else. Calico's own
 * are on Google Drive, shared with anyone who has the link.
 *   - howToUse:   how to use the page: connect the calendar or write the
 *                 schedule, set up the profile, accept a session, get paid.
 *   - principles: Calico's principles: how a session is given.
 * A null link is not shown and is not a step.
 */
export const ONBOARDING_VIDEOS = Object.freeze({
  howToUse: 'https://drive.google.com/file/d/1HLcINjfRwU6cz8yQMNTKZh_f-S5XrGH4/view?usp=sharing',
  principles: 'https://drive.google.com/file/d/1SajX24DVFRZ3zPyS_9D74iSNEEezZmyW/view?usp=sharing',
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
