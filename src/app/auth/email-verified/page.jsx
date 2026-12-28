'use client';

import { Suspense, useSyncExternalStore } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import CalicoLogo from '../../../../public/CalicoLogo.png';
import CalicoCat from '../../components/BrandMotion/CalicoCat';
import { CheckCircle2, XCircle, AlertCircle } from 'lucide-react';
import '../login/Login.css';
import { useAuth } from '../../context/SecureAuthContext';
import {
  readPendingBooking,
  consumePendingBooking,
} from '../../services/utils/pendingBooking';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';

// Cross-tab aware: the 'storage' event re-reads if another tab consumes the
// pending booking while this page is open.
const subscribeToStorage = (onChange) => {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
};
const getServerSnapshot = () => null;

export default function EmailVerifiedPage() {
  return (
    <Suspense fallback={<div className="login-page PrimaryBackground" />}>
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
      icon: <CheckCircle2 className="w-16 h-16 text-green-500" />,
      title: t('auth.emailVerified.successTitle'),
      message: t('auth.emailVerified.successMessage'),
    },
    already: {
      icon: <AlertCircle className="w-16 h-16 text-yellow-500" />,
      title: t('auth.emailVerified.alreadyTitle'),
      message: t('auth.emailVerified.alreadyMessage'),
    },
    expired: {
      icon: <XCircle className="w-16 h-16 text-[var(--calico-orange-text)]" />,
      title: t('auth.emailVerified.expiredTitle'),
      message: t('auth.emailVerified.expiredMessage'),
    },
    error: {
      icon: <XCircle className="w-16 h-16 text-red-500" />,
      title: t('auth.emailVerified.errorTitle'),
      message: t('auth.emailVerified.errorMessage'),
    },
  };

  const current = config[status] || config.error;

  return (
    <main className="login-page PrimaryBackground">
      <section className="login-wrapper">
        <div className="login-card">
          <div className="flex flex-col justify-center items-center">
            <Image src={CalicoLogo} alt="Calico" className="logoImg w-28 md:w-36" priority />
            <CalicoCat scene={status === 'success' || status === 'already' ? 'welcome' : 'linkFailed'} className="mt-3" />
            <div className="mt-4">{current.icon}</div>
            <PageTitle className="mb-1 mt-4">{current.title}</PageTitle>
          </div>

          <p className="text-gray-600 mt-4 text-sm">{current.message}</p>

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
            variant="primary" size="lg" className="w-full mt-6"
          >
            {hasSession
              ? (pendingBookingUrl || returnTo
                  ? t('auth.emailVerified.continueBooking')
                  : t('auth.emailVerified.goHome'))
              : t('auth.emailVerified.goLogin')}
          </Button>
        </div>
      </section>
    </main>
  );
}
