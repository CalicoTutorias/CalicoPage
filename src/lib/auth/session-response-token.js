/**
 * Enlace firmado del correo que le pide al tutor confirmar una tutoría.
 *
 * Es un JWT de `JWT_SECRET` con `purpose` propio: abre solo la respuesta de esa
 * tutoría, nunca una sesión (jwt.js → verifyToken rechaza lo que trae
 * `purpose`). Vence cuando empieza la tutoría. No se guarda en la base: que
 * sirva una sola vez lo decide el estado de la tutoría, no el enlace.
 */

import jwt from 'jsonwebtoken';

const PURPOSE = 'session_response';

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error('JWT_SECRET environment variable is not set');
  return value;
}

/**
 * @param {{ sessionId: string, tutorId: string, expiresAt: Date|string }} args
 * @returns {string}
 */
export function signSessionResponseToken({ sessionId, tutorId, expiresAt }) {
  const exp = Math.floor(new Date(expiresAt).getTime() / 1000);
  return jwt.sign({ sub: tutorId, sid: sessionId, purpose: PURPOSE, exp }, secret(), { algorithm: 'HS256' });
}

/**
 * @param {string|null|undefined} token
 * @returns {{ sessionId: string, tutorId: string, expired: boolean }|null}
 *   null when it is not one of ours. An expired one still says which session it
 *   was for, so the page can show its state; it must not change anything.
 */
export function readSessionResponseToken(token) {
  if (typeof token !== 'string' || !token) return null;
  try {
    const payload = jwt.verify(token, secret(), { algorithms: ['HS256'], ignoreExpiration: true });
    if (payload?.purpose !== PURPOSE || !payload.sub || !payload.sid || !Number.isInteger(payload.exp)) return null;
    return { sessionId: payload.sid, tutorId: payload.sub, expired: payload.exp * 1000 <= Date.now() };
  } catch {
    return null;
  }
}
