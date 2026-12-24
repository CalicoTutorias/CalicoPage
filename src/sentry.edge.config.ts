import * as Sentry from '@sentry/nextjs';
import { SERVER_DATA_COLLECTION } from './sentry.data-collection';

// Runtime Edge (middleware). Misma configuración que el server.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  dataCollection: SERVER_DATA_COLLECTION,
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.05,
});
