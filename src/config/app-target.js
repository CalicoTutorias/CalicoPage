/**
 * Qué despliegue es este.
 *
 * El monolito lo sirve todo. Al separarse, el sitio público (Front-Calico) deja
 * de tener panel de administración: el panel es otro sitio, con su propio
 * dominio y su propia sesión, y el sitio no lo enlaza.
 *
 * `NEXT_PUBLIC_APP_TARGET` la fija el `next.config.mjs` de Front-Calico (clave
 * `env`), no un `.env`: así no depende de configurar bien cada despliegue. Sin
 * definir, es el monolito.
 */
export const HAS_ADMIN_PANEL = process.env.NEXT_PUBLIC_APP_TARGET !== 'front';
