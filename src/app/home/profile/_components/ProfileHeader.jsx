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
import ProfileStats from './ProfileStats';

/** The top of the page: photo, name, career, badges, the figures and the button to edit. */
export default function ProfileHeader({ user, role, availability, loading, progress, onEdit, onPhotoChange }) {
  const { t } = useI18n();

  return (
    <ProfileSection aria-labelledby="profile-name">
      <div className="flex flex-col items-center gap-[var(--space-3)] text-center sm:flex-row sm:gap-[var(--space-4)] sm:text-left">
        <div id={PROFILE_PHOTO_ANCHOR} className="shrink-0 scroll-mt-28">
          <ProfilePhoto name={user.name} url={user.profilePictureUrl} onChange={onPhotoChange} />
        </div>
        <div className="min-w-0 max-w-full sm:flex-1">
          <h2 id="profile-name" className="text-balance text-[length:var(--type-h3)] font-bold leading-[var(--leading-tight)] text-[var(--calico-ink)] [overflow-wrap:anywhere]">
            {user.name || '—'}
          </h2>
          {user.career?.name && (
            <p className="mt-1 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{user.career.name}</p>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 sm:justify-start">
            <UniversityBadge code={user.verifiedUniversity} />
            {role === 'tutor' && availability && (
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
          </div>
        </div>
        <Button variant="soft" size="sm" className="shrink-0 sm:self-start" onClick={onEdit}>
          <Pencil aria-hidden="true" />{t('profile.editProfile')}
        </Button>
      </div>
      <ProfileStats role={role} loading={loading} progress={progress} review={user.tutorProfile} />
    </ProfileSection>
  );
}
