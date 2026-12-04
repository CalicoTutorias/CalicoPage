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
