'use client';

import { useI18n } from '@/lib/i18n';

const NS = 'profile.stats';

/**
 * The figures under the name, in one row. Before the first session there is
 * nothing to show. Only a tutor has a rating here: what tutors think of a
 * student is never shown to the student.
 */
export default function ProfileStats({ role, loading, progress, review }) {
  const { t, locale } = useI18n();
  if (!loading && !progress?.sessions) return null;

  const { sessions, minutes = 0, courses, capped } = progress ?? {};
  // Only the latest sessions were read: there are at least these.
  const atLeast = (value) => (capped ? `${value}+` : value);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const stats = [
    { key: 'sessions', value: atLeast(sessions) },
    { key: 'hours', value: atLeast(rest ? t(`${NS}.hoursMinutes`, { hours, minutes: rest }) : t(`${NS}.hoursOnly`, { hours })) },
    { key: 'courses', value: atLeast(courses) },
  ];
  if (role === 'tutor' && review?.numReview > 0) {
    stats.push({
      key: 'rating',
      value: Number(review.review).toLocaleString(locale === 'en' ? 'en-US' : 'es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    });
  }

  return (
    <dl
      aria-busy={loading || undefined}
      className="mt-[var(--space-3)] flex flex-wrap justify-around gap-x-[var(--space-3)] gap-y-[var(--space-2)] border-t border-[var(--calico-slate-200)] pt-[var(--space-3)] sm:justify-start sm:gap-x-[var(--space-6)]"
    >
      {stats.map(({ key, value }) => (
        <div key={key} className="flex flex-col-reverse items-center sm:items-start">
          <dt className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{t(`${NS}.${key}`)}</dt>
          <dd className="text-[length:var(--type-h3)] font-bold leading-[var(--leading-tight)] text-[var(--calico-ink)]">{loading ? '…' : value}</dd>
        </div>
      ))}
    </dl>
  );
}
