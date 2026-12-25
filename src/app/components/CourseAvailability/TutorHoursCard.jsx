'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Star } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';

/** Two rows of four on a phone; with more, the last cell opens the rest. */
const MAX_CELLS = 8;

function Rating({ tutor }) {
  const { t } = useI18n();
  const inCourse = tutor.reviewCount > 0;
  const count = inCourse ? tutor.reviewCount : tutor.overallReviewCount;

  if (!(count > 0)) {
    return <span className="block text-sm text-[var(--calico-slate-500)]">{t('courseAvailability.newTutor')}</span>;
  }

  const rating = Number(inCourse ? tutor.rating : tutor.overallRating).toFixed(1);
  const label = inCourse ? `ratingHere${count === 1 ? 'One' : 'Many'}` : 'ratingElsewhere';
  return (
    <span className="flex flex-wrap items-center gap-x-1 text-sm text-[var(--calico-slate-500)]">
      <Star className="size-4 shrink-0 text-[var(--calico-orange)]" fill="currentColor" aria-hidden="true" />
      <span className="font-semibold text-[var(--calico-ink)]">{rating}</span>
      <span>{t(`courseAvailability.${label}`, { count })}</span>
    </span>
  );
}

/**
 * One tutor of the course on the chosen day: who they are, what the session
 * costs with them and the hours they have free. Tapping an hour books it.
 * Without hours, it says so and offers the next day they have (`nextDay`).
 * Every card keeps room for the same parts (one line of description, two rows of
 * hours), so they are all the same size whatever each tutor has.
 *
 * @param {object} props
 * @param {object} props.tutor
 * @param {string} props.courseId
 * @param {boolean} props.hasBioLine   keep the line of the description even if this tutor has none
 * @param {string|null} props.price    what a session of the chosen length costs, already formatted
 * @param {Array<{ start: Date, end: Date }>} props.hours
 * @param {string} props.emptyText   shown when there are no hours
 * @param {(date: Date) => string} props.formatTime
 * @param {{ label: string, onSelect: () => void }|null} props.nextDay
 * @param {(hour: { start: Date, end: Date }) => void} props.onBook
 */
export default function TutorHoursCard({ tutor, courseId, hasBioLine, price, hours, emptyText, formatTime, nextDay, onBook }) {
  const { t } = useI18n();
  const nameId = useId();
  const [expanded, setExpanded] = useState(false);
  const firstRevealedRef = useRef(null);

  const folded = !expanded && hours.length > MAX_CELLS;
  const shown = folded ? hours.slice(0, MAX_CELLS - 1) : hours;

  // The button that opened the rest is gone: keep the keyboard where it was.
  useEffect(() => {
    if (expanded) firstRevealedRef.current?.focus({ preventScroll: true });
  }, [expanded]);

  return (
    <li
      aria-labelledby={nameId}
      className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-[var(--elev-1)]"
      data-testid="tutor-hours"
      data-expanded={expanded || undefined}
    >
      <div className="flex items-start gap-3">
        <Avatar className="size-14">
          {tutor.profilePictureUrl && <AvatarImage src={tutor.profilePictureUrl} alt="" className="object-cover" />}
          <AvatarFallback className="bg-[var(--calico-orange-soft)] text-lg font-bold text-[var(--calico-orange-text)]">
            {tutor.name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h4 id={nameId} title={tutor.name} className="truncate text-base font-bold leading-snug text-[var(--calico-ink)]">{tutor.name}</h4>
          <Rating tutor={tutor} />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
            {price && <span className="text-sm font-semibold tabular-nums text-[var(--calico-ink)]">{price}</span>}
            <Button asChild variant="link" className="-mr-1 h-11 px-1 has-[>svg]:px-1 -my-2">
              <Link
                href={routes.TUTOR_DETAIL(tutor.id, { courseId })}
                aria-label={t('courseAvailability.viewProfileOf', { tutor: tutor.name })}
              >
                {t('courseAvailability.viewProfile')}
                <ChevronRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {hasBioLine && <p className="h-5 truncate text-sm text-[var(--calico-slate-700)]">{tutor.bio}</p>}

      {hours.length > 0 ? (
        <div className="grid min-h-24 grid-cols-3 content-start gap-2 min-[360px]:grid-cols-4" role="group" aria-label={t('courseAvailability.hoursOf', { tutor: tutor.name })}>
          {shown.map((hour, index) => (
            <Button
              key={hour.start.toISOString()}
              ref={index === MAX_CELLS - 1 ? firstRevealedRef : undefined}
              type="button"
              variant="outline"
              className="h-11 px-1 font-semibold tabular-nums"
              aria-label={t('courseAvailability.bookWith', {
                time: t('courseAvailability.timeRange', { start: formatTime(hour.start), end: formatTime(hour.end) }),
                tutor: tutor.name,
              })}
              onClick={() => onBook(hour)}
            >
              {formatTime(hour.start)}
            </Button>
          ))}
          {folded && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 px-1 text-[var(--calico-orange-text)]"
              aria-label={t('courseAvailability.moreHoursOf', { count: hours.length - shown.length, tutor: tutor.name })}
              onClick={() => setExpanded(true)}
            >
              {t('courseAvailability.moreHours', { count: hours.length - shown.length })}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl bg-[var(--calico-slate-50)] p-2 text-center text-sm text-[var(--calico-slate-500)]">
          <span>{emptyText}</span>
          {nextDay && (
            <Button type="button" variant="outline" className="h-11" onClick={nextDay.onSelect}>
              {t('courseAvailability.nextDay', { day: nextDay.label })}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
