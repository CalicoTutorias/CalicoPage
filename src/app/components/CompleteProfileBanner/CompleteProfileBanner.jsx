'use client';

/**
 * Soft, persistent nudge shown across the student app whenever the logged-in
 * user is missing the fields Google sign-up skips (phone / career). Links to
 * the one-screen completar-perfil flow.
 *
 * Renders nothing when: auth is loading, the user is logged out, the profile
 * is already complete, or we're already on the completar-perfil page (no point
 * nudging toward the page you're on).
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useAuth } from '../../context/SecureAuthContext';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import { isProfileComplete } from '@/shared/utils/profile';

export default function CompleteProfileBanner() {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const pathname = usePathname();

  if (loading || !user?.isLoggedIn) return null;
  if (isProfileComplete(user)) return null;
  if (pathname === routes.COMPLETE_PROFILE) return null;

  return (
    <div className="mx-auto w-full max-w-[var(--app-shell-max-width)] px-4 pt-4 sm:px-6 md:px-8">
      <Notice
        kind="warning"
        action={
          <Button asChild variant="soft" size="sm">
            <Link href={routes.COMPLETE_PROFILE}>{t('common.completeProfileBanner.cta')}</Link>
          </Button>
        }
      >
        {t('common.completeProfileBanner.message')}
      </Notice>
    </div>
  );
}
