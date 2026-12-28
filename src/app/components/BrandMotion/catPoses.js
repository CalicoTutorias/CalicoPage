/**
 * The one catalogue of drawings of the cat. Screens ask CalicoCat for a scene
 * ("notFound"), never for a drawing, so a new drawing only changes this file:
 *
 *  1. Save it as a transparent PNG in public/marca/mascota/<pose>.png.
 *  2. Add its size in pixels to CAT_POSES.
 *  3. Point the scenes that should use it to the new pose.
 *
 * base, durmiendo and estambre have no scene yet.
 */
export const CAT_POSES = {
  base: [565, 640],
  calendario: [640, 484],
  celebrando: [627, 640],
  confundido: [564, 640],
  durmiendo: [640, 443],
  ensenando: [640, 458],
  escribiendo: [585, 640],
  estambre: [620, 640],
  gafas: [565, 640],
  graduado: [541, 640],
  laptop: [551, 640],
  leyendo: [640, 634],
  saludando: [638, 640],
  sobre: [585, 640],
};

export const CAT_SCENES = {
  // Front page and offers
  studentBenefit1: 'ensenando',
  studentBenefit2: 'calendario',
  studentBenefit3: 'leyendo',
  studentBenefit4: 'graduado',
  tutorBenefit1: 'gafas',
  tutorBenefit2: 'calendario',
  tutorBenefit3: 'celebrando',
  tutorBenefit4: 'laptop',
  landingClosing: 'celebrando',
  packages: 'escribiendo',

  // Something went well
  success: 'celebrando',
  reviewThanks: 'celebrando',

  // Nothing here yet
  emptyCourses: 'escribiendo',
  emptyHistory: 'leyendo',
  emptySessions: 'leyendo',
  emptyTutorSessions: 'gafas',
  emptyEvents: 'leyendo',
  emptyNews: 'leyendo',
  emptyPayments: 'laptop',
  emptyPackages: 'leyendo',
  emptyTutorEvents: 'gafas',
  noResults: 'confundido',

  // Access and the site itself
  welcome: 'saludando',
  notFound: 'confundido',
  verifyEmail: 'sobre',
  linkFailed: 'confundido',
  maintenance: 'laptop',
  recoverPassword: 'confundido',
};
