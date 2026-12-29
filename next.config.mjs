import { withSentryConfig } from '@sentry/nextjs/config';

const isDev = process.env.NODE_ENV !== 'production';

// Kept as an array so each directive is easy to read and diff.
const cspDirectives = [
  "default-src 'self'",
  // Next.js requires 'unsafe-inline' for its hydration scripts.
  // 'unsafe-eval' is needed in dev for hot-reload; stripped in production.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://checkout.wompi.co https://accounts.google.com https://www.gstatic.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // data: for base64 avatars; blob: for object URLs; *.amazonaws.com for S3
  "img-src 'self' data: blob: https://*.amazonaws.com https://lh3.googleusercontent.com https://storage.googleapis.com",
  // API and OAuth endpoints the browser needs to reach directly.
  // *.amazonaws.com is required for the browser's direct PUT to S3 presigned
  // URLs (session attachment uploads) — without it the browser blocks the
  // request at the CSP layer before it leaves the machine, which XHR reports
  // to JS as a generic network error indistinguishable from a real outage.
  "connect-src 'self' https://api.wompi.co https://production.wompi.co https://sandbox.wompi.co https://accounts.google.com https://*.amazonaws.com",
  // Wompi renders its checkout in an iframe
  "frame-src https://checkout.wompi.co",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Upgrade insecure requests in production
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const SECURITY_HEADERS = [
  {
    key: 'Content-Security-Policy',
    value: cspDirectives,
  },
  {
    // Prevents clickjacking; redundant with frame-ancestors but kept for
    // older browsers that don't support CSP level 2.
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    // 2-year HSTS with preload — tells browsers to ALWAYS use HTTPS.
    // Only effective in production; safe to send in dev too.
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    // Prevents MIME-type sniffing attacks.
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    // Send full URL only for same-origin requests; strip to origin for
    // cross-origin navigations (no path leakage to third-party servers).
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    // Deny access to sensitive browser APIs not used by the app.
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.wompi.co")',
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [
      {
        // Apply to all routes
        source: '/(.*)',
        headers: SECURITY_HEADERS,
      },
    ];
  },

  async redirects() {
    return [
      {
        source: '/tutor/courses',
        destination: '/tutor/materias',
        permanent: false,
      },
      // Paquetes: ya no tienen página. Las horas se eligen al abrir una materia
      // y ahí mismo salen los tutores (?courseId= pasa solo).
      { source: '/home/paquetes', destination: '/home/buscar-tutores', permanent: false },
      {
        source: '/home/paquetes/comprar',
        missing: [{ type: 'query', key: 'tutorId' }],
        destination: '/home/buscar-tutores',
        permanent: false,
      },
      // Admin: secciones que se unieron (14 → 9 entradas). Las rutas viejas
      // siguen sirviendo: llevan a su sub-pestaña. El orden importa: las que
      // miran ?tab= van antes que la genérica de la misma ruta.
      { source: '/home/admin/growth', destination: '/home/admin/dashboard?tab=growth', permanent: false },
      { source: '/home/admin/payouts', destination: '/home/admin/finanzas?tab=payouts', permanent: false },
      { source: '/home/admin/coupons', destination: '/home/admin/marketing?tab=coupons', permanent: false },
      { source: '/home/admin/news', destination: '/home/admin/marketing?tab=news', permanent: false },
      { source: '/home/admin/posts', destination: '/home/admin/marketing', permanent: false },
      {
        source: '/home/admin/tutors',
        has: [{ type: 'query', key: 'tab', value: 'recruitment' }],
        destination: '/home/admin/users?tab=recruitment',
        permanent: false,
      },
      {
        source: '/home/admin/tutors',
        has: [{ type: 'query', key: 'tab', value: '(active|suspended)' }],
        destination: '/home/admin/users?tab=tutors',
        permanent: false,
      },
      { source: '/home/admin/tutors', destination: '/home/admin/users?tab=requests', permanent: false },
      { source: '/home/admin/tutors/:userId', destination: '/home/admin/users/:userId?tab=tutor', permanent: false },
      {
        source: '/home/admin/courses',
        has: [{ type: 'query', key: 'tab', value: 'courseRequests' }],
        destination: '/home/admin/users?tab=requests',
        permanent: false,
      },
    ];
  },

  serverExternalPackages: ['@prisma/client', '@prisma/engines', 'bcrypt'],

  turbopack: {},
};

export default withSentryConfig(nextConfig, {
  // Slugs de tu organización y proyecto en Sentry (para subir source maps).
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Token de build; si falta, se omite la subida de source maps (sin romper el build).
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Solo loguea la subida de source maps en CI.
  silent: !process.env.CI,
  // Enruta los eventos por el propio servidor (same-origin): respeta el CSP
  // estricto (connect-src 'self') y esquiva bloqueadores de anuncios.
  tunnelRoute: '/monitoring',
});
