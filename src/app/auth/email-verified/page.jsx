'use client';

import { Suspense, useSyncExternalStore } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import AuthCard, { AuthCardFallback } from '../../components/Auth/AuthCard';
import { useAuth } from '../../context/SecureAuthContext';
import {
  readPendingBooking,
  consumePendingBooking,
} from '../../services/utils/pendingBooking';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import { Button } from '@/components/ui/button';

// Cross-tab aware: the 'storage' event re-reads if another tab consumes the
// pending booking while this page is open.
const subscribeToStorage = (onChange) => {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
};
const getServerSnapshot = () => null;

export default function EmailVerifiedPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
      <EmailVerifiedContent />
    </Suspense>
  );
}

function EmailVerifiedContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { t } = useI18n();
  const { user } = useAuth();

  const status = searchParams.get('status'); // success | already | expired | error
  // Sanitized before ANY use: it is an open-redirect vector.
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));

  // Only drives the CTA label. useSyncExternalStore keeps SSR/hydration
  // consistent (server snapshot: null) without setState-in-effect.
  const pendingBookingUrl = useSyncExternalStore(
    subscribeToStorage,
    readPendingBooking,
    getServerSnapshot,
  );

  // Fresh verifications auto-login server-side (see /api/auth/verify-email),
  // so confirm-email hydrated the context before landing here.
  const hasSession = status === 'success' && user.isLoggedIn;

  const config = {
    success: {
      title: t('auth.emailVerified.successTitle'),
      message: t('auth.emailVerified.successMessage'),
    },
    already: {
      title: t('auth.emailVerified.alreadyTitle'),
      message: t('auth.emailVerified.alreadyMessage'),
    },
    expired: {
      title: t('auth.emailVerified.expiredTitle'),
      message: t('auth.emailVerified.expiredMessage'),
    },
    error: {
      title: t('auth.emailVerified.errorTitle'),
      message: t('auth.emailVerified.errorMessage'),
    },
  };

  const current = config[status] || config.error;

  return (
    <AuthCard
      scene={status === 'success' || status === 'already' ? 'welcome' : 'linkFailed'}
      title={current.title}
      text={current.message}
    >
      <Button
        onClick={() => {
          if (hasSession) {
            // Resume the booking the user was in the middle of, if any.
            const pendingBooking = consumePendingBooking();
            router.push(returnTo || pendingBooking || routes.HOME);
          } else {
            // No live session (e.g. verified on another device): the
            // login page picks the pending booking up after signing in.
            router.push(withReturnTo(routes.LOGIN, returnTo));
          }
        }}
        variant="primary" size="lg"
      >
        {hasSession
          ? (pendingBookingUrl || returnTo
              ? t('auth.emailVerified.continueBooking')
              : t('auth.emailVerified.goHome'))
          : t('auth.emailVerified.goLogin')}
      </Button>
    </AuthCard>
  );
}
