/**
 * First steps of an approved tutor (plan F9.4): what they still have to set up
 * so students can find them, book them and Calico can pay them. The server
 * decides which ones are done (tutor-onboarding.service); the tutor home shows
 * them in this order.
 *
 * Pure module: no Prisma, no React.
 */

export const ONBOARDING_STEP = Object.freeze({
  COURSES: 'courses',
  CALENDAR: 'calendar',
  AVAILABILITY: 'availability',
  PHOTO: 'photo',
  BIO: 'bio',
  PAYOUT_KEY: 'payoutKey',
});

export const ONBOARDING_STEPS = Object.freeze(Object.values(ONBOARDING_STEP));

/**
 * Welcome videos for new tutors: how to use the page and Calico's principles.
 * The team has not recorded them yet. Paste the link here (YouTube, Drive…)
 * and it shows up in the first-steps card; while it is null, nothing is shown.
 */
export const ONBOARDING_VIDEOS = Object.freeze({
  howToUse: null,
  principles: null,
});
