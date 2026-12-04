/**
 * Única base de la API para todo el código de navegador.
 *
 * Siempre es relativa (`/api`): el front llama a su propio origen y, cuando la
 * API viva en otro despliegue, un rewrite de Next la reenvía. Así la cookie de
 * sesión (HttpOnly, SameSite=Strict) sigue siendo de primera parte y no hace
 * falta CORS. No la cambies por una URL absoluta ni la leas de una variable de
 * entorno: la mitad de los servicios quedaría cruzando de origen sin cookie.
 */
export const API_URL = '/api';

/**
 * Origen absoluto de la API para el código que corre en el servidor del front
 * (generateMetadata, server components): ahí no hay origen propio al que
 * resolver una ruta relativa. `API_ORIGIN` apunta al despliegue de la API; sin
 * ella se usa la URL pública de la app, que también la sirve o la reenvía.
 */
export function apiOrigin() {
  const origin = process.env.API_ORIGIN || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  return origin.replace(/\/+$/, '');
}
