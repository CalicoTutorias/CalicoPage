import * as Sentry from '@sentry/nextjs';
import { SERVER_DATA_COLLECTION } from './sentry.data-collection';

// Runtime Node.js (API routes, Server Components, business services).
// Sin DSN el SDK queda inactivo, así que es seguro tenerlo antes de configurar prod.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  dataCollection: SERVER_DATA_COLLECTION,

  // Tracing inteligente para optimizar las 10,000 transacciones mensuales
  tracesSampler: (samplingContext) => {
    if (process.env.NODE_ENV !== 'production') return 1.0;

    // En la v11 el nombre del span es solo el método ("GET") cuando se decide el
    // muestreo, así que la ruta se lee de los atributos y no del nombre.
    const { attributes } = samplingContext;
    const path = String(attributes?.['url.path'] ?? attributes?.['http.target'] ?? samplingContext.name ?? '');

    // Rutas críticas de dinero y reservas: Monitorear al 100%
    if (path.includes('/api/payments') || path.includes('/api/sessions/book')) {
      return 1.0;
    }

    // Healthchecks de Neon/Postgres: 0% (ahorro total de transacciones)
    if (path.includes('/api/health')) {
      return 0.0;
    }

    // Resto de la aplicación: 5%
    return 0.05;
  },

  // Filtrar errores esperados de navegación interna de Next.js
  beforeSend(event, hint) {
    const error = hint.originalException as Error | undefined;
    if (error?.message?.includes('NEXT_REDIRECT') || error?.message?.includes('NEXT_NOT_FOUND')) {
      return null;
    }
    return event;
  },
});
