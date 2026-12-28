'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '../../../lib/i18n';
import { useAuth } from '../../context/SecureAuthContext';
import { UniversityEmailService } from '../../services/core/UniversityEmailService';
import routes from '../../../routes';
import AuthCard, { AuthCardFallback } from '../../components/Auth/AuthCard';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';

/**
 * Landing of the university-email link. Verifying needs an explicit click
 * (POST), so mail scanners that prefetch the link don't confirm it. No
 * session needed: the link is often opened on the phone's mail app.
 */
export default function ConfirmUniversityPage() {
  return (
    <Suspense fallback={<AuthCardFallback />}>
      <ConfirmUniversityContent />
    </Suspense>
  );
}

const RESULT_KEYS = new Set(['success', 'invalid', 'expired', 'taken', 'unsupported']);

function ConfirmUniversityContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const { user, refreshUserData } = useAuth();
  const token = searchParams.get('token') || '';
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const handleConfirm = async () => {
    if (submitting || !token) return;
    setSubmitting(true);
    const res = await UniversityEmailService.verify(token);
    setResult(RESULT_KEYS.has(res.status) ? res : { status: 'error' });
    setSubmitting(false);
    if (res.status === 'success' && user?.isLoggedIn) await refreshUserData();
  };

  const success = result?.status === 'success';
  const nextHref = user?.isLoggedIn ? routes.PROFILE : routes.LOGIN;

  return (
    <AuthCard scene="verifyEmail" title={t('university.confirm.title')} text={token && !result ? t('university.confirm.description') : null}>
      {!token && <Notice kind="warning">{t('university.confirm.missingToken')}</Notice>}
      {result && (
        <div role={success ? 'status' : 'alert'}>
          <Notice kind={success ? 'help' : 'warning'}>
            {t(`university.confirm.result.${result.status}`, { university: result.university?.name ?? '' })}
          </Notice>
        </div>
      )}

      {token && !result ? (
        <Button type="button" onClick={handleConfirm} loading={submitting} variant="primary" size="lg">
          {submitting ? t('university.confirm.confirming') : t('university.confirm.button')}
        </Button>
      ) : (
        <Button type="button" onClick={() => router.push(nextHref)} variant="primary" size="lg">
          {user?.isLoggedIn ? t('university.confirm.goProfile') : t('university.confirm.goLogin')}
        </Button>
      )}
    </AuthCard>
  );
}
