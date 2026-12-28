'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '../../../lib/i18n';
import { AuthService } from '../../services/utils/AuthService';
import routes from '../../../routes';
import AuthCard, { AuthCardFallback } from '../../components/Auth/AuthCard';
import { stripWhitespace } from '@/shared/utils/validation';
import { PasswordField, PasswordRules, passesPasswordRules } from '../../components/Auth/AuthFields';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
      <ResetPasswordContent />
    </Suspense>
  );
}

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();

  const resetToken = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const allRulesPass = passesPasswordRules(password);
  const passwordsMatch = password && password === confirmPassword;
  const canSubmit = allRulesPass && passwordsMatch && !loading;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;

    setLoading(true);
    setError('');
    try {
      await AuthService.resetPassword(resetToken, password);
      setSuccess(true);
      setTimeout(() => router.push(routes.LOGIN), 2500);
    } catch (err) {
      setError(t(`auth.resetPassword.${err.message === 'RESET_TOKEN_INVALID' ? 'tokenExpired' : 'genericError'}`));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard scene="recoverPassword" title={t('auth.resetPassword.title')} text={t('auth.resetPassword.description')}>
      {success ? (
        <div role="status">
          <Notice kind="help" title={t('auth.resetPassword.success')}>{t('auth.resetPassword.redirecting')}</Notice>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--space-3)]">
          <PasswordField
            label={t('auth.resetPassword.newPassword')}
            autoComplete="new-password"
            placeholder={t('auth.resetPassword.newPasswordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(stripWhitespace(e.target.value))}
          />
          <PasswordRules password={password} />
          <PasswordField
            label={t('auth.resetPassword.confirmPassword')}
            autoComplete="new-password"
            placeholder={t('auth.resetPassword.confirmPasswordPlaceholder')}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(stripWhitespace(e.target.value))}
            error={confirmPassword && !passwordsMatch ? t('auth.resetPassword.passwordsDontMatch') : null}
          />
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" variant="primary" size="lg" loading={loading} disabled={!canSubmit}>
            {t('auth.resetPassword.submitButton')}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
