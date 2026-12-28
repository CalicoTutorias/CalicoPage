'use client';

/**
 * One line on the student home while the user is missing the fields Google
 * sign-up skips (phone / career), with the way to the one-screen form. The dot
 * on "Inicio" (Header) leads here from the other pages. Renders nothing once
 * the profile is complete.
 */

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useAuth } from '../../context/SecureAuthContext';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import { isProfileComplete } from '@/shared/utils/profile';

export default function CompleteProfileBanner({ className }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();

  if (loading || !user?.isLoggedIn) return null;
  if (isProfileComplete(user)) return null;

  return (
    <Notice
      kind="warning"
      className={className}
      action={
        <Button asChild variant="secondary" size="sm">
          <Link href={routes.COMPLETE_PROFILE}>{t('common.completeProfileBanner.cta')}</Link>
        </Button>
      }
    >
      {t('common.completeProfileBanner.message')}
    </Notice>
  );
}
