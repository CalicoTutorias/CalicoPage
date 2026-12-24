// Qué datos puede mandar el servidor (Node y Edge) a Sentry.
//
// Desde la v11 el SDK recoge por defecto los cuerpos de las peticiones, los
// valores de las consultas SQL y la IP del usuario. Calico maneja pagos y datos
// personales, así que se fija explícitamente lo mismo que recogía la v10
// (tabla "dataCollection" de la guía de migración de Sentry 10 → 11).
const DENY = { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] };

export const SERVER_DATA_COLLECTION = {
  userInfo: false,
  cookies: DENY,
  httpHeaders: { request: DENY, response: DENY },
  httpBodies: [],
  urlQueryParams: DENY,
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: true, variables: false },
  frameContextLines: 7,
};

// En el navegador la v10 no adjuntaba cookies.
export const BROWSER_DATA_COLLECTION = { ...SERVER_DATA_COLLECTION, cookies: false };
