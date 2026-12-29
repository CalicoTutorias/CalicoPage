"use client";

/**
 * Public events listing: upcoming, listed, published events, and a "Past"
 * tab with the history of events that took place (attendance and rating;
 * the comments are on each event page). Reachable without login; the layout
 * (ViewerShell) puts it inside the app for students and tutors. Also served at
 * /repasos (the poster URL). A ?ref=<source> on the listing is passed on to every card,
 * so the registration still records it; ?tab=pasados opens the history.
 */

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EventService } from '../services/core/EventService';
import { useI18n } from '../../lib/i18n';
import EventCard from '../components/Events/EventCard';
import PastEventsList from '../components/Events/PastEventsList';
import styles from './eventos.module.css';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterTabs } from '@/components/ui/filters';
import { Notice } from '@/components/ui/notice';

const SOURCE_RE = /^[a-z0-9_-]{1,40}$/;
const TABS = ['upcoming', 'past'];
/** routes.EVENTS_PAST ends in ?tab=pasados. */
const PAST_TAB_PARAM = 'pasados';

/** ?ref= of the current URL when valid (read in a callback: no useSearchParams Suspense boundary needed). */
function currentSource() {
  const ref = (new URLSearchParams(window.location.search).get('ref') || '').toLowerCase();
  return SOURCE_RE.test(ref) ? ref : undefined;
}

/** ?tab=pasados opens the history (links from the home "see all"). */
function initialTab() {
  return new URLSearchParams(window.location.search).get('tab') === PAST_TAB_PARAM ? 'past' : 'upcoming';
}

export default function EventosPage() {
  const { t } = useI18n();

  // status: 'loading' | 'ready' | 'error'
  const [state, setState] = useState({ status: 'loading', events: [], source: undefined });
  const [tab, setTab] = useState('upcoming');

  // State is only touched in the response callback, never synchronously in
  // the effect body (react-hooks/set-state-in-effect).
  const load = useCallback(
    () => EventService.listPublic().then((res) => {
      setTab(initialTab());
      setState(
        res.success
          ? { status: 'ready', events: res.events ?? [], source: currentSource() }
          : { status: 'error', events: [], source: undefined },
      );
    }),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setState({ status: 'loading', events: [], source: undefined });
    load();
  };

  return (
    <div className="page-container">
      <PageHeader title={t('events.list.pageTitle')} subtitle={t('events.list.pageSubtitle')} />

      <FilterTabs
        className="mb-[var(--space-3)]"
        label={t('events.tabs.label')}
        value={tab}
        onChange={setTab}
        options={TABS.map((name) => ({ value: name, label: t(`events.tabs.${name}`) }))}
      />

      {tab === 'past' && <PastEventsList />}

      {tab === 'upcoming' && state.status === 'loading' && (
        <div className={styles.grid} aria-hidden="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className={`${styles.skeleton} ${styles.skeletonCard}`} />
          ))}
        </div>
      )}

      {tab === 'upcoming' && state.status === 'error' && (
        <Notice
          kind="error"
          action={<Button type="button" variant="secondary" size="sm" onClick={retry}>{t('common.retry')}</Button>}
        >
          {t('events.list.loadError')}
        </Notice>
      )}

      {tab === 'upcoming' && state.status === 'ready' && state.events.length === 0 && (
        <EmptyState scene="emptyEvents" title={t('events.list.emptyTitle')} text={t('events.list.emptyText')} />
      )}

      {tab === 'upcoming' && state.status === 'ready' && state.events.length > 0 && (
        <div className={styles.grid}>
          {state.events.map((event) => (
            <EventCard key={event.id} event={event} source={state.source} />
          ))}
        </div>
      )}
    </div>
  );
}
