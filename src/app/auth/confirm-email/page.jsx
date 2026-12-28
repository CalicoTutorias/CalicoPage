'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '../../../lib/i18n';
import { useAuth } from '../../context/SecureAuthContext';
import { AuthService } from '../../services/utils/AuthService';
import { consumePendingBooking } from '../../services/utils/pendingBooking';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import routes from '../../../routes';
import AuthCard, { AuthCardFallback } from '../../components/Auth/AuthCard';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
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
    <AuthCard scene="verifyEmail" title={t('auth.confirmEmail.title')} text={token ? t('auth.confirmEmail.description') : null}>
      {token ? (
        <Button onClick={handleConfirm} loading={submitting} variant="primary" size="lg">
          {submitting ? t('auth.confirmEmail.confirming') : t('auth.confirmEmail.confirmButton')}
        </Button>
      ) : (
        <>
          <Notice kind="warning">{t('auth.confirmEmail.missingToken')}</Notice>
          <Button onClick={() => router.push(routes.LOGIN)} variant="primary" size="lg">
            {t('auth.emailVerified.goLogin')}
          </Button>
        </>
      )}
    </AuthCard>
  );
}
