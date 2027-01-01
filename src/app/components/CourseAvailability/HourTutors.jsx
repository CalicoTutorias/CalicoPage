'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import TutorLink from './TutorLink';

/** Tutors shown in each hour before "ver más". */
const MAX_TUTORS = 3;

/**
 * One hour of the day and who can teach at it: each tutor with their rating,
 * the total price of the session and the button that books it.
 *
 * @param {object} props
 * @param {string} props.label   "08:00 – 09:30"
 * @param {Array} props.tutors   already in order
 * @param {string} props.courseId
 * @param {(tutor: object) => import('react').ReactNode} props.priceOf   formatted
 * @param {(tutor: object) => void} props.onBook
 */
export default function HourTutors({ label, tutors, courseId, priceOf, onBook }) {
  const { t } = useI18n();
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  const firstRevealed = useRef(null);
  const shown = expanded ? tutors : tutors.slice(0, MAX_TUTORS);
  const hidden = tutors.length - shown.length;

  // The button that opened the rest is gone: keep the keyboard where it was.
  useEffect(() => {
    if (expanded) firstRevealed.current?.querySelector('a')?.focus({ preventScroll: true });
  }, [expanded]);

  return (
    <li aria-labelledby={titleId} className="grid gap-x-4 border-t border-[var(--calico-slate-200)] py-[var(--space-2)] lg:grid-cols-[7rem_minmax(0,1fr)]">
      <h4 id={titleId} className="pt-2 text-[length:var(--type-body-sm)] font-bold tabular-nums text-[var(--calico-ink)] lg:pt-3.5">{label}</h4>
      <ul>
        {shown.map((tutor, index) => {
          const price = priceOf(tutor);
          return (
            <li key={tutor.id} ref={index === MAX_TUTORS ? firstRevealed : undefined} className="flex items-center gap-3 py-1.5">
              <TutorLink tutor={tutor} courseId={courseId} />
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                {price && <span className="text-[length:var(--type-body-sm)] font-semibold tabular-nums text-[var(--calico-ink)]">{price}</span>}
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  aria-label={t('courseAvailability.bookWith', { time: label, tutor: tutor.name })}
                  onClick={() => onBook(tutor)}
                >
                  {t('availability.calendar.slots.book')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <Button
          type="button"
          variant="text"
          size="sm"
          className="justify-self-start lg:col-start-2"
          aria-label={t('courseAvailability.moreTutorsAt', { count: hidden, time: label })}
          onClick={() => setExpanded(true)}
        >
          {t('courseAvailability.moreTutors', { count: hidden })}
        </Button>
      )}
    </li>
  );
}
