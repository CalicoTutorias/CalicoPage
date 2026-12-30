'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import SessionItem from '@/app/components/SessionsPanel/SessionItem';
import routes from '@/routes';
import { upcomingOf } from '../_lib/progress';
import ProfileSection from './ProfileSection';

const NS = 'profile.upcoming';
const VISIBLE = 3;
const REFRESH_MS = 60_000;

/** Where each role goes with nothing booked, and to see all of its sessions. */
const ROLES = {
  student: { scene: 'emptySessions', start: routes.SEARCH_TUTORS, all: routes.HISTORY },
  tutor: { scene: 'emptyTutorSessions', start: routes.TUTOR_DISPONIBILIDAD, all: routes.TUTOR_MIS_TUTORIAS },
};

/** The next sessions, the same cards as the home, or the way to get one. */
export default function UpcomingSessions({ user, role, loading, failed, sessions, onRetry, onChanged }) {
  const { t } = useI18n();
  const router = useRouter();
  const [now, setNow] = useState(() => new Date());
  const { scene, start, all } = ROLES[role];

  // Keeps "in progress" and the Meet button right while the page stays open.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  const upcoming = upcomingOf(sessions ?? [], now, user?.uid);

  let content;
  if (failed) {
    content = (
      <Notice kind="error" action={<Button size="sm" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>}>
        {t(`${NS}.loadError`)}
      </Notice>
    );
  } else if (loading) {
    content = <div aria-busy="true" className="h-16 animate-pulse rounded-[var(--radius-lg)] bg-[var(--calico-slate-100)] motion-reduce:animate-none" />;
  } else if (upcoming.length === 0) {
    content = (
      <EmptyState
        scene={scene}
        className="py-0"
        title={t(`${NS}.${role}.empty`)}
        action={<Button asChild><Link href={start}>{t(`${NS}.${role}.cta`)}</Link></Button>}
      />
    );
  } else {
    content = (
      <ul className="flex flex-col gap-2">
        {upcoming.slice(0, VISIBLE).map((session) => (
          <li key={session.id}>
            <SessionItem
              session={session}
              role={role}
              user={user}
              now={now}
              onOpen={() => router.push(routes.SESSION_DETAIL(session.id))}
              onChanged={onChanged}
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ProfileSection
      id="proximas-tutorias"
      title={t(`${NS}.title`)}
      action={sessions?.length > 0 && <Button asChild variant="link" size="sm"><Link href={all}>{t(`${NS}.all`)}</Link></Button>}
    >
      {content}
    </ProfileSection>
  );
}
