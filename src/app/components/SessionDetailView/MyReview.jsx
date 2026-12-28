'use client';

import { useState } from 'react';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import ReviewModal from '../ReviewModal/ReviewModal';
import { reviewOf } from '../SessionsPanel/classifySessions';

const NS = 'sessionDetailView.myReview';

/**
 * The student's review of a session that is over: the way to leave it, or what
 * they wrote and the way to change it. `onOpenChange` says when its window is open.
 */
export default function MyReview({ session, user, onOpenChange, onChanged }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const review = reviewOf(session, user?.uid);

  const toggle = (next) => {
    setOpen(next);
    onOpenChange?.(next);
    if (!next) onChanged?.();
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">{t(`${NS}.title`)}</h3>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {review ? (
          <div className="min-w-0">
            <div className="flex gap-0.5" role="img" aria-label={t(`${NS}.stars`, { rating: review.rating })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  className="size-4"
                  fill={n <= review.rating ? 'var(--calico-orange)' : 'none'}
                  stroke={n <= review.rating ? 'var(--calico-orange)' : 'var(--calico-slate-300)'}
                />
              ))}
            </div>
            {review.comment && <p className="mt-1 text-sm text-gray-700 break-words">{review.comment}</p>}
          </div>
        ) : (
          <p className="text-sm text-gray-700">{t(`${NS}.prompt`)}</p>
        )}
        <Button size="sm" variant={review ? 'secondary' : 'primary'} onClick={() => toggle(true)}>
          {t(`${NS}.${review ? 'edit' : 'rate'}`)}
        </Button>
      </div>
      {open && (
        <ReviewModal session={session} currentUser={{ ...user, id: user.uid }} allowEdit onClose={() => toggle(false)} />
      )}
    </div>
  );
}
