'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { useI18n } from '../../../lib/i18n';
import { useAuth } from '../../context/SecureAuthContext';
import { AuthService } from '../../services/utils/AuthService';
import { consumePendingBooking } from '../../services/utils/pendingBooking';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import routes from '../../../routes';
import CalicoLogo from '../../../../public/CalicoLogo.png';
import CalicoCat from '../../components/BrandMotion/CalicoCat';
import { AlertCircle } from 'lucide-react';
import '../login/Login.css';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={<div className="login-page PrimaryBackground" />}>
      <ConfirmEmailContent />
    </Suspense>
  );
}

function ConfirmEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const { refreshUserData } = useAuth();

  const token = searchParams.get('token') || '';
  // From the email link, so it also works in a browser other than the one the
  // person registered in. Sanitized before ANY use: it is an open-redirect vector.
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (submitting || !token) return;
    setSubmitting(true);
    // 'invalid' from the API maps to the 'error' state on the result page,
    // which renders the "request a new link" message.
    const { status } = await AuthService.verifyEmail(token);

    if (status === 'success') {
      // A fresh verification also issued the session cookie (auto-login).
      // Hydrate the auth context; if the user was mid-booking when they were
      // sent to register, drop them straight back into it.
      const sessionOk = await refreshUserData();
      if (sessionOk) {
        // Same priority as the login page: the explicit target, then the stored
        // one. Consumed either way, so it cannot resurface on a later visit.
        const pendingBooking = consumePendingBooking();
        const target = returnTo || pendingBooking;
        if (target) {
          router.replace(target);
          return;
        }
      }
    }

    const mapped = status === 'invalid' ? 'error' : status;
    router.replace(withReturnTo(`${routes.EMAIL_VERIFIED}?status=${encodeURIComponent(mapped)}`, returnTo));
  };

  return (
    <main className="login-page PrimaryBackground">
      <section className="login-wrapper">
        <div className="login-card">
          <div className="flex flex-col justify-center items-center">
            <Image src={CalicoLogo} alt="Calico" className="logoImg w-28 md:w-36" priority />
            <CalicoCat scene="verifyEmail" className="mt-3" />
            <PageTitle className="mb-1 mt-4">{t('auth.confirmEmail.title')}</PageTitle>
          </div>

          {token ? (
            <>
              <p className="text-gray-600 mt-4 text-sm">
                {t('auth.confirmEmail.description')}
              </p>

              <Button
                onClick={handleConfirm}
                disabled={submitting}
                variant="primary" size="lg" className="w-full mt-6"
              >
                {submitting
                  ? t('auth.confirmEmail.confirming')
                  : t('auth.confirmEmail.confirmButton')}
              </Button>
            </>
          ) : (
            <>
              <div className="mt-4 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-left">
                <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <p className="text-amber-800 text-xs leading-relaxed">
                  {t('auth.confirmEmail.missingToken')}
                </p>
              </div>

              <Button
                onClick={() => router.push(routes.LOGIN)}
                variant="primary" size="lg" className="w-full mt-6"
              >
                {t('auth.emailVerified.goLogin')}
              </Button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
