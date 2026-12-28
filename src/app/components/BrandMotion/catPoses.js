/**
 * The one catalogue of drawings of the cat. Screens ask CalicoCat for a scene
 * ("notFound"), never for a drawing, so a new drawing only changes this file:
 *
 *  1. Save it as a transparent PNG in public/marca/mascota/<pose>.png.
 *  2. Add its size in pixels to CAT_POSES.
 *  3. Point the scenes that should use it to the new pose.
 */
export const CAT_POSES = {
  celebrando: [254, 343],
  escribiendo: [181, 182],
  gafas: [150, 182],
  graduado: [138, 186],
  laptop: [177, 185],
  leyendo: [188, 185],
};

export const CAT_SCENES = {
  // Front page and offers
  studentBenefits: 'graduado',
  tutorBenefits: 'gafas',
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
  noResults: 'gafas',

  // Waiting for a drawing of their own; meanwhile, the closest of the six
  welcome: 'graduado', //          → saludando
  notFound: 'gafas', //            → confundido
  verifyEmail: 'escribiendo', //   → con un sobre
  maintenance: 'laptop',
  recoverPassword: 'laptop', //    → confundido
};
