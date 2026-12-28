'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { MetricCard } from '@/components/ui/metric-card';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { MAX_SESSIONS } from '../_lib/progress';
import ProfileSection from './ProfileSection';

const NS = 'profile.progress';

/** Where each role goes with no session yet, and with one booked that has not happened. */
const ROLES = {
  student: { scene: 'emptySessions', start: routes.SEARCH_TUTORS, mine: routes.HISTORY },
  tutor: { scene: 'emptyTutorSessions', start: routes.TUTOR_DISPONIBILIDAD, mine: routes.TUTOR_MIS_TUTORIAS },
};

/**
 * "Cómo voy": four figures, each with what it means. With no session yet it
 * invites to the first one instead of showing zeros. `rating`: { average,
 * count }, or null when it could not be read.
 */
export default function HowIAmDoing({ role, loading, failed, progress, rating, onRetry }) {
  const { t, locale } = useI18n();
  const text = (key, vars) => t(`${NS}.${role}.${key}`, vars);

  let content;
  if (failed) {
    content = (
      <Notice kind="error" action={<Button size="sm" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>}>
        {t(`${NS}.loadError`)}
      </Notice>
    );
  } else if (!loading && progress.sessions === 0) {
    const { scene, start, mine } = ROLES[role];
    const state = progress.booked ? 'booked' : 'none';
    content = (
      <EmptyState
        scene={scene}
        title={text(`${state}.title`)}
        text={text(`${state}.text`)}
        action={<Button asChild><Link href={progress.booked ? mine : start}>{text(`${state}.cta`)}</Link></Button>}
      />
    );
  } else {
    const hours = Math.floor((progress?.minutes ?? 0) / 60);
    const minutes = (progress?.minutes ?? 0) % 60;
    const metrics = [
      { key: 'sessions', value: progress?.sessions },
      { key: 'hours', value: minutes ? t(`${NS}.hoursMinutes`, { hours, minutes }) : t(`${NS}.hours`, { hours }) },
      { key: 'courses', value: progress?.courses },
      {
        key: 'rating',
        value: rating?.count > 0
          ? Number(rating.average).toLocaleString(locale === 'en' ? 'en-US' : 'es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
          : null,
        empty: t(`${NS}.${rating ? 'noRating' : 'ratingError'}`),
      },
    ];
    content = (
      <>
        <div className="grid grid-cols-1 gap-[var(--space-2)] min-[360px]:grid-cols-2 xl:grid-cols-4">
          {metrics.map(({ key, ...metric }) => (
            <MetricCard key={key} loading={loading} label={text(`${key}.label`)} hint={text(`${key}.hint`)} {...metric} />
          ))}
        </div>
        {progress?.capped && (
          <p className="mt-[var(--space-2)] text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{t(`${NS}.capped`, { count: MAX_SESSIONS })}</p>
        )}
      </>
    );
  }

  return <ProfileSection id="como-voy" title={t(`${NS}.title`)}>{content}</ProfileSection>;
}
