'use client';

/**
 * Tutor home card asking a tutor without a description to write one: students
 * read it in the "About me" section of the public profile before booking
 * (plan F8.4). It cannot be dismissed; it goes away once the description is
 * saved. The link opens the profile's edit form (#sobre-mi).
 *
 * Props:
 *  - bio: the tutor's current description; null/undefined while it loads
 *    (renders nothing), '' when they have none.
 */

import Link from 'next/link';
import { ArrowRight, PenLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';

export default function TutorBioNudge({ bio, className = '' }) {
  const { t } = useI18n();
  if (bio == null || String(bio).trim()) return null;

  return (
    <aside
      aria-labelledby="tutor-bio-nudge-title"
      className={`rounded-2xl border border-[var(--calico-blue-tutor-soft)] bg-white/95 shadow-sm px-4 py-4 sm:px-5 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <span className="flex-shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-full bg-[var(--calico-blue-tutor-soft)] text-[var(--calico-blue-tutor)]">
            <PenLine className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p id="tutor-bio-nudge-title" className="text-sm sm:text-base font-semibold text-gray-900 leading-snug">
              {t('tutorHome.bioNudge.title')}
            </p>
            <p className="text-sm text-gray-600 mt-0.5 leading-relaxed">{t('tutorHome.bioNudge.body')}</p>
          </div>
        </div>
        <Button asChild variant="primary" size="sm" className="self-start sm:self-center shrink-0">
          <Link href={`${routes.PROFILE}#${routes.TUTOR_ABOUT_ANCHOR}`}>
            {t('tutorHome.bioNudge.cta')}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </aside>
  );
}
