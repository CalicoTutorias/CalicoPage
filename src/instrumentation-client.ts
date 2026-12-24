import * as Sentry from '@sentry/nextjs';
import { BROWSER_DATA_COLLECTION } from './sentry.data-collection';

// Runtime del navegador. El DSN es público (NEXT_PUBLIC_*); sin él el SDK no envía nada.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  dataCollection: BROWSER_DATA_COLLECTION,
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.05,
  // 0% de sesiones normales para cuidar la cuota gratuita, 10% de sesiones con error en producción
  replaysSessionSampleRate: 0.0,
  replaysOnErrorSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
  integrations: [
    Sentry.replayIntegration({
      maskAllText: true,
      blockAllMedia: false,
    }),
  ],
  // Filtro de errores comunes de extensiones y navegadores para no consumir la cuota de 5,000 eventos
  ignoreErrors: [
    'ResizeObserver loop completed with undelivered notifications',
    'ResizeObserver loop limit exceeded',
    'Network request failed',
    'Load failed',
    'Failed to fetch',
    'AbortError',
    'Non-Error promise rejection captured',
  ],
});

// Instrumenta las navegaciones del App Router.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
