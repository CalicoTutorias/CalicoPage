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
 * PROVISIONAL: the team has not recorded theirs yet, so these are public videos
 * by others (a Google Meet tutorial and advice for tutors). Replace each link
 * with Calico's own; a null one is not shown.
 */
export const ONBOARDING_VIDEOS = Object.freeze({
  howToUse: 'https://www.youtube.com/watch?v=IjcZnouXvNE',
  principles: 'https://www.youtube.com/watch?v=_vE4c28qioE',
});
