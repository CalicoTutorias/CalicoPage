'use client';

import Link from 'next/link';
import { Star } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';

/** Reviews in this course; without them, the ones of their other courses. */
function Rating({ tutor }) {
  const { t, locale } = useI18n();
  const here = tutor.reviewCount > 0;
  const count = here ? tutor.reviewCount : tutor.overallReviewCount;
  if (!(count > 0)) return <span>{t('courseAvailability.newTutor')}</span>;

  const rating = Number(here ? tutor.rating : tutor.overallRating)
    .toLocaleString(locale === 'en' ? 'en-US' : 'es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const label = here ? `ratingHere${count === 1 ? 'One' : 'Many'}` : 'ratingElsewhere';
  return (
    <span>
      <Star className="mr-1 inline size-3.5 fill-[var(--calico-orange)] align-[-0.125em] text-[var(--calico-orange)]" aria-hidden="true" />
      <span className="sr-only">{t('ui.tutor.rating')} </span>
      <span className="font-semibold text-[var(--calico-ink)]">{rating}</span>
      {' '}
      {t(`courseAvailability.${label}`, { count })}
    </span>
  );
}

/**
 * A tutor inside a course: photo, name and rating are one link to their profile
 * with the course already chosen. TutorChip cannot take the course to the
 * profile nor tell reviews of other courses; when it does, it replaces this.
 */
export default function TutorLink({ tutor, courseId, children }) {
  return (
    <Link
      href={routes.TUTOR_DETAIL(tutor.id, { courseId })}
      className="group flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-sm)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2"
    >
      <Avatar className="size-10">
        {tutor.profilePictureUrl && <AvatarImage src={tutor.profilePictureUrl} alt="" className="object-cover" />}
        <AvatarFallback className="bg-[var(--role-soft)] text-[length:var(--type-label)] font-bold text-[var(--role-text)]" aria-hidden="true">
          {tutor.name.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-col text-[length:var(--type-caption)] leading-[var(--leading-snug)] text-[var(--calico-body-muted)]">
        <span className="line-clamp-2 text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)] underline-offset-4 [overflow-wrap:anywhere] group-hover:underline">
          {tutor.name}
        </span>
        <Rating tutor={tutor} />
        {children}
      </span>
    </Link>
  );
}
