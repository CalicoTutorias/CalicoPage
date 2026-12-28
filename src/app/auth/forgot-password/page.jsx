'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '../../../lib/i18n';
import { AuthService } from '../../services/utils/AuthService';
import routes from '../../../routes';
import AuthCard, { AuthCardFallback } from '../../components/Auth/AuthCard';
import { TextField } from '../../components/Auth/AuthFields';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
      <ForgotPasswordContent />
    </Suspense>
  );
}

function ForgotPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();

  const sent = searchParams.get('sent') === 'true';
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email) {
      setError(t('auth.forgotPassword.emailRequired'));
      return;
    }

    setLoading(true);
    try {
      const result = await AuthService.forgotPassword(email);
      if (result?.error === 'EMAIL_NOT_VERIFIED') {
        router.push(`${routes.VERIFY_EMAIL}?email=${encodeURIComponent(email)}`);
        return;
      }
      // Show confirmation — don't reveal if account exists
      router.push(`${routes.FORGOT_PASSWORD}?sent=true`);
    } catch {
      setError(t('auth.forgotPassword.genericError'));
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <AuthCard
        scene="verifyEmail"
        title={t('auth.forgotPassword.sentTitle')}
        text={t('auth.forgotPassword.sentText')}
        loginHref={routes.LOGIN}
      />
    );
  }

  return (
    <AuthCard
      title={t('auth.forgotPassword.title')}
      text={t('auth.forgotPassword.description')}
      loginHref={routes.LOGIN}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--space-3)]">
        <TextField
          label={t('auth.login.email')}
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t('auth.login.emailPlaceholder')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" variant="primary" size="lg" loading={loading} disabled={!email}>
          {t('auth.forgotPassword.submitButton')}
        </Button>
      </form>
    </AuthCard>
  );
}
