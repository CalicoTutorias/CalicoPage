'use client';

import Link from 'next/link';
import { ArrowRight, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { AvailabilityBadge } from '@/app/components/AvailabilityStatus/AvailabilityStatus';
import { PROFILE_PHOTO_ANCHOR } from '@/app/components/AvailabilityNudgeBanner/AvailabilityNudgeBanner';
import UniversityBadge from '@/app/components/UniversityBadge/UniversityBadge';
import routes from '@/routes';
import ProfilePhoto from './ProfilePhoto';
import ProfileSection from './ProfileSection';
import TutorPreferences from './TutorPreferences';

/** "Quién soy": photo, name, career and, for a tutor, what students read before booking. */
export default function WhoIAm({ user, isTutor, availability, onEdit, onPhotoChange }) {
  const { t } = useI18n();
  const bio = user.tutorProfile?.bio;

  return (
    <ProfileSection aria-label={t('profile.whoIAm')}>
      <div className="flex flex-col items-center gap-[var(--space-2)] text-center">
        <div id={PROFILE_PHOTO_ANCHOR} className="scroll-mt-28">
          <ProfilePhoto name={user.name} url={user.profilePictureUrl} onChange={onPhotoChange} />
        </div>
        <div className="min-w-0 max-w-full">
          <h2 className="text-balance text-[length:var(--type-h3)] font-bold leading-[var(--leading-tight)] text-[var(--calico-ink)] [overflow-wrap:anywhere]">
            {user.name || '—'}
          </h2>
          {user.career?.name && (
            <p className="mt-1 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{user.career.name}</p>
          )}
        </div>
        <UniversityBadge code={user.verifiedUniversity} />
        {isTutor && availability && (
          availability.status === 'ok' ? <AvailabilityBadge availability={availability} /> : (
            <Link
              href={routes.TUTOR_DISPONIBILIDAD}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-sm)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)]"
            >
              <AvailabilityBadge availability={availability} />
              <ArrowRight className="size-3.5 text-[var(--calico-body-muted)]" aria-hidden="true" />
            </Link>
          )
        )}
        <Button variant="soft" size="sm" onClick={onEdit}>
          <Pencil aria-hidden="true" />{t('profile.editProfile')}
        </Button>
      </div>

      {isTutor && (
        <>
          <div id={routes.TUTOR_ABOUT_ANCHOR} className="mt-[var(--space-4)] scroll-mt-28 border-t border-[var(--calico-slate-200)] pt-[var(--space-3)]">
            <h3 className="mb-1 text-[length:var(--type-body-sm)] font-bold text-[var(--calico-ink)]">{t('profile.about')}</h3>
            {bio ? (
              <p className="whitespace-pre-line text-[length:var(--type-body-sm)] text-[var(--calico-ink)] [overflow-wrap:anywhere]">{bio}</p>
            ) : (
              <>
                <p className="mb-2 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t('profile.aboutTutorDescription')}</p>
                <Button variant="soft" size="sm" onClick={onEdit}>{t('profile.aboutWrite')}</Button>
              </>
            )}
          </div>
          <TutorPreferences />
        </>
      )}
    </ProfileSection>
  );
}
