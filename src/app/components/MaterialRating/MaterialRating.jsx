'use client';

/**
 * Stars for ALL the study material of a tutoring session or of a repaso (F8.8),
 * never for one file.
 *  - MaterialRatingInput: the student's "Was this material helpful?". Optional;
 *    another star changes it. `onRate(n)` saves it and resolves to the services'
 *    `{ success, rating }`. While it saves, further presses are ignored instead
 *    of disabling the buttons, so keyboard focus stays where it was.
 *  - MaterialRatingSummary: what the tutor and admins see, the average and how
 *    many students rated. Students never see it.
 * Who may rate is decided by the server; render the input only where the student
 * can already download the material.
 */

import { useId, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { MATERIAL_RATING_MAX } from '@/shared/materials/material-rating';
import { countKey } from '@/shared/utils/event-format';

const STARS = Array.from({ length: MATERIAL_RATING_MAX }, (_, i) => i + 1);
const STAR_ON = 'text-[var(--calico-orange)] fill-[var(--calico-orange)]';
const STAR_OFF = 'text-[var(--calico-slate-300)]';

export function MaterialRatingInput({ initialRating = null, onRate }) {
  const { t } = useI18n();
  const labelId = useId();
  const [rating, setRating] = useState(initialRating ?? 0);
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const saving = useRef(false);

  const rate = async (n) => {
    if (saving.current) return;
    saving.current = true;
    const previous = rating;
    setRating(n);
    setStatus('saving');
    try {
      const res = await onRate(n);
      if (res?.success) {
        setRating(res.rating ?? n);
        setStatus('saved');
      } else {
        setRating(previous);
        setStatus('error');
      }
    } catch {
      setRating(previous);
      setStatus('error');
    } finally {
      saving.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-1 border-t border-[var(--calico-slate-100)] pt-3">
      <p id={labelId} className="text-sm font-medium text-[var(--calico-ink)]">{t('materialRating.question')}</p>
      <div role="group" aria-labelledby={labelId} aria-busy={status === 'saving'} className="flex gap-0.5">
        {STARS.map((n) => (
          <Button
            key={n}
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 rounded-[var(--radius-md)] hover:bg-[var(--calico-orange-soft)]"
            aria-label={n === 1 ? t('materialRating.starOne') : t('materialRating.stars', { count: n })}
            aria-pressed={rating === n}
            onClick={() => rate(n)}
          >
            <Star aria-hidden="true" className={`size-6 transition-colors ${n <= rating ? STAR_ON : STAR_OFF}`} />
          </Button>
        ))}
      </div>
      <p role="status" className="text-xs text-[var(--calico-body-muted)]">
        {status === 'saved' ? t('materialRating.saved') : ''}
      </p>
      {status === 'error' && (
        <p role="alert" className="text-xs font-medium text-[var(--calico-danger-strong)]">{t('materialRating.error')}</p>
      )}
    </div>
  );
}

/**
 * `rating` is the API's { average, count }. With no ratings it says so, or
 * renders nothing when `hideEmpty`.
 */
export function MaterialRatingSummary({ rating, hideEmpty = false, className = '' }) {
  const { t, locale } = useI18n();
  if (!rating || (!rating.count && hideEmpty)) return null;

  const base = `flex items-center gap-1 text-xs text-[var(--calico-body-muted)] ${className}`.trim();
  if (!rating.count) return <p className={base}>{t('materialRating.summaryNone')}</p>;

  const average = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-CO', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(rating.average);
  return (
    <p className={base}>
      <Star aria-hidden="true" className={`size-3.5 shrink-0 ${STAR_ON}`} />
      {t(countKey('materialRating.summary', rating.count), { average, count: rating.count })}
    </p>
  );
}
