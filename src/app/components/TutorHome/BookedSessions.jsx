'use client';

/**
 * Above the first steps: the sessions a tutor already has booked and the
 * requests to answer, so nobody loses sight of a class while they finish the
 * steps. The nearest ones; the rest are in "Mis sesiones". Nothing when none.
 */

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import SessionDetailView from '../SessionDetailView/SessionDetailView';
import SessionItem from '../SessionsPanel/SessionItem';
import { openSessions } from '../Welcome/greetingLine';

const VISIBLE = 2;

export default function BookedSessions({ sessions, user, onChanged, className = '' }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(null);
  const now = new Date();
  const open = openSessions(sessions, now);
  if (open.length === 0 && !selected) return null;

  return (
    <section aria-label={t('tutorHome.booked.title')} className={className}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-[length:var(--type-body)] font-bold text-[var(--calico-ink)]">{t('tutorHome.booked.title')}</h2>
        <Button asChild variant="link">
          <Link href={routes.TUTOR_MIS_TUTORIAS}>
            {open.length > VISIBLE ? t('tutorHome.booked.all', { count: open.length }) : t('tutorHome.booked.open')}
          </Link>
        </Button>
      </div>
      <ul className="space-y-2">
        {open.slice(0, VISIBLE).map((session) => (
          <li key={session.id}>
            <SessionItem session={session} role="tutor" user={user} now={now} onOpen={() => setSelected(session)} onChanged={onChanged} />
          </li>
        ))}
      </ul>
      {selected && (
        <SessionDetailView
          session={selected}
          isModal
          onClose={() => {
            setSelected(null);
            onChanged(); // it may have been accepted, moved or canceled in the detail
          }}
        />
      )}
    </section>
  );
}
