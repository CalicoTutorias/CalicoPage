'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import TutorLink from './TutorLink';

/** On a computer they are a list: these are open from the start. */
const MAX_LISTED = 4;

/**
 * For whoever starts from the tutor: everyone who teaches the course, each one
 * a link to their profile. A row that scrolls on a phone, a short list on a computer.
 */
export default function CourseTutors({ tutors, courseId, title }) {
  const { t, formatCurrency } = useI18n();
  const titleId = useId();
  const [all, setAll] = useState(false);

  return (
    <section aria-labelledby={titleId} className="min-w-0 border-t border-[var(--calico-slate-200)] pt-[var(--space-2)]">
      <h3 id={titleId} className="text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]">{title}</h3>
      <ul className="relative -mx-[var(--space-3)] mt-1 flex gap-2 overflow-x-auto px-[var(--space-3)] py-1 md:mx-0 md:flex-col md:gap-1 md:overflow-visible md:px-0">
        {tutors.map((tutor, index) => (
          <li
            key={tutor.id}
            className={`flex w-60 max-w-[80%] shrink-0 rounded-[var(--radius-md)] border border-[var(--calico-slate-200)] px-2.5 py-1.5 md:w-auto md:max-w-none md:border-0 md:px-0 ${index >= MAX_LISTED && !all ? 'md:hidden' : ''}`}
          >
            <TutorLink tutor={tutor} courseId={courseId}>
              {tutor.pricePerHour > 0 && <span>{t('ui.course.price', { price: formatCurrency(tutor.pricePerHour) })}</span>}
            </TutorLink>
          </li>
        ))}
      </ul>
      {tutors.length > MAX_LISTED && !all && (
        <Button type="button" variant="text" size="sm" className="mt-1 hidden md:inline-flex" onClick={() => setAll(true)}>
          {t('courseAvailability.allTutors', { count: tutors.length })}
        </Button>
      )}
    </section>
  );
}
