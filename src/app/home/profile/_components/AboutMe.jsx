'use client';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import ProfileSection from './ProfileSection';

/** What students read about the tutor before booking. */
export default function AboutMe({ bio, onEdit }) {
  const { t } = useI18n();
  return (
    <ProfileSection id={routes.TUTOR_ABOUT_ANCHOR} title={t('profile.about')}>
      {bio ? (
        <p className="whitespace-pre-line text-[length:var(--type-body-sm)] text-[var(--calico-ink)] [overflow-wrap:anywhere]">{bio}</p>
      ) : (
        <>
          <p className="mb-2 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t('profile.aboutTutorDescription')}</p>
          <Button variant="soft" size="sm" onClick={onEdit}>{t('profile.aboutWrite')}</Button>
        </>
      )}
    </ProfileSection>
  );
}
