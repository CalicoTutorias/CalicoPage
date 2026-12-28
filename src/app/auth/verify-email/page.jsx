'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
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

const POLL_INTERVAL_MS = 3000;
const RESEND_COOLDOWN_S = 120;

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
      <VerifyEmailContent />
    </Suspense>
  );
}

function VerifyEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const { refreshUserData } = useAuth();

  const email = searchParams.get('email') || '';
  // Sanitized before ANY use: it is an open-redirect vector.
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));

  const [countdown, setCountdown] = useState(RESEND_COOLDOWN_S);
  const [resending, setResending] = useState(false);
  const [resend, setResend] = useState(null); // null | 'sent' | 'failed'
  // The poll fires every 3 s; without this guard two in-flight checks could
  // both detect "verified" and race each other's redirect (the second one
  // would consume an already-consumed pending booking and land on HOME).
  const redirecting = useRef(false);

  // Countdown timer for resend button
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => setCountdown((c) => c - 1), 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  // Poll for verification status
  const checkVerification = useCallback(async () => {
    if (!email || redirecting.current) return;
    try {
      const data = await AuthService.checkVerification(email);
      if (data.isEmailVerified && !redirecting.current) {
        redirecting.current = true;
        // If the link was confirmed in another tab of THIS browser, the
        // auto-login cookie is already set — pick the session up here and
        // resume the pending booking (if any). Confirmed on another device?
        // No cookie here: go to login, which consumes the pending booking
        // itself after a fresh sign-in.
        const sessionOk = await refreshUserData();
        if (sessionOk) {
          const pendingBooking = consumePendingBooking();
          router.replace(returnTo || pendingBooking || routes.HOME);
        } else {
          router.replace(withReturnTo(routes.LOGIN, returnTo));
        }
      }
    } catch {
      // Silent — retry on next poll
    }
  }, [email, returnTo, router, refreshUserData]);

  // Sondea solo mientras la pestaña está visible: una pestaña olvidada en esta
  // pantalla generaba una invocación cada 3 s indefinidamente. Al volver a la
  // pestaña se comprueba de inmediato y se reanuda el sondeo.
  useEffect(() => {
    if (!email) return;
    let interval = null;

    const start = () => {
      if (!interval) interval = setInterval(checkVerification, POLL_INTERVAL_MS);
    };
    const stop = () => {
      if (interval) clearInterval(interval);
      interval = null;
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkVerification();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkVerification, email]);

  const handleResend = async () => {
    if (countdown > 0 || resending) return;
    setResending(true);
    setResend(null);
    try {
      await AuthService.resendVerificationEmail(email, returnTo);
      setResend('sent');
      setCountdown(RESEND_COOLDOWN_S);
    } catch {
      setResend('failed');
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthCard
      scene="verifyEmail"
      title={t('auth.verifyEmail.title')}
      text={t('auth.verifyEmail.description')}
      back={{ href: withReturnTo(routes.LOGIN, returnTo), label: t('auth.verifyEmail.backToLogin') }}
    >
      {email && <p className="break-all text-center font-semibold text-[var(--calico-ink)]">{email}</p>}
      <p className="text-center text-[length:var(--type-label)] text-[var(--calico-body-muted)]">
        {t('auth.verifyEmail.instructions')}
      </p>

      {/* Many people do not find the email: it lands in spam or the address has a typo. */}
      {resend === 'failed'
        ? <Notice kind="error">{t('auth.verifyEmail.resendError')}</Notice>
        : <Notice kind="help">{t('auth.verifyEmail.spamWarning')}</Notice>}

      <Button onClick={handleResend} disabled={countdown > 0} loading={resending} variant="primary" size="lg">
        {countdown > 0
          ? `${t('auth.verifyEmail.resendButton')} (${countdown}s)`
          : t('auth.verifyEmail.resendButton')}
      </Button>
      <p role="status" className="text-center text-[length:var(--type-label)] text-[var(--calico-green-success-text)] empty:hidden">
        {resend === 'sent' ? t('auth.verifyEmail.resendSuccess') : null}
      </p>
    </AuthCard>
  );
}
