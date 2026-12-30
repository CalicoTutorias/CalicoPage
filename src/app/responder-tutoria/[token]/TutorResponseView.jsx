'use client';

/**
 * /responder-tutoria/[token] — where Confirmar and Denegar of the tutor's email
 * lead. The signed link is enough: no login. Opening the page changes nothing
 * (mail clients visit the links on their own); the answer is a press here.
 *
 * Every state comes from the server (tutor-confirmation.service): a session
 * already answered, canceled or given to someone else says so.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, CalendarDays, MessageSquareText, UserRound, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { PageTitle } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import CalicoCat from '../../components/BrandMotion/CalicoCat';
import YarnLoader from '../../components/BrandMotion/YarnLoader';
import TutorAnswer from '../../components/TutorAnswer/TutorAnswer';
import { TutorConfirmationService } from '../../services/core/TutorConfirmationService';
import InvitationHeader from '../../invitacion/[key]/InvitationHeader';

const NS = 'tutorResponse';
const BOGOTA = 'America/Bogota';
const BADGE = { pending: 'pending', confirmed: 'confirmed', declined: 'canceled', canceled: 'canceled', expired: 'paused' };

function Fact({ Icon, label, children }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-5 shrink-0 text-[var(--role-text)]" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{label}</dt>
        <dd className="text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)] [overflow-wrap:anywhere]">{children}</dd>
      </div>
    </div>
  );
}

export default function TutorResponseView({ token, startDeclining }) {
  const { t, formatDate, formatDateTime } = useI18n();
  const [status, setStatus] = useState('loading'); // loading | ready | missing | error
  const [view, setView] = useState(null);
  const [answered, setAnswered] = useState(false); // by a press on this page
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    TutorConfirmationService.preview(token).then((res) => {
      if (!active) return;
      if (res.success) setView(res.view);
      setStatus(res.success ? 'ready' : res.code === 'NOT_FOUND' ? 'missing' : 'error');
    });
    return () => { active = false; };
  }, [token, version]);

  const onAnswer = useCallback(async (given) => {
    const res = await TutorConfirmationService.answer(token, given);
    // Answered meanwhile somewhere else: the page shows what it ended up as.
    if (res.code === 'ALREADY_ANSWERED') setVersion((v) => v + 1);
    if (!res.success) return res.code;
    setView(res.view);
    setAnswered(res.changed);
    return null;
  }, [token]);

  const retry = () => {
    setStatus('loading');
    setVersion((v) => v + 1);
  };

  let body;
  if (status === 'loading') {
    body = <YarnLoader label={t(`${NS}.loading`)} tone="tutor" className="py-[var(--space-5)]" />;
  } else if (status === 'error') {
    body = (
      <Notice kind="error" action={<Button variant="secondary" size="sm" onClick={retry}>{t('common.retry')}</Button>}>
        {t(`${NS}.loadError`)}
      </Notice>
    );
  } else if (status === 'missing' || view.state === 'reassigned') {
    const key = status === 'missing' ? 'missing' : 'reassigned';
    body = (
      <div className="flex flex-col items-start gap-[var(--space-3)]">
        <PageTitle>{t(`${NS}.title.${key}`)}</PageTitle>
        <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t(`${NS}.body.${key}`)}</p>
        <Button asChild><Link href={routes.TUTOR_MIS_TUTORIAS}>{t(`${NS}.goToSessions`)}</Link></Button>
      </div>
    );
  } else {
    const { state } = view;
    const hour = (value) => formatDateTime(value, { hour: 'numeric', minute: '2-digit', timeZone: BOGOTA });
    const student = view.studentName || t(`${NS}.someStudent`);
    const texts = { student, course: view.course?.name || '' };
    body = (
      <div className="flex flex-col gap-[var(--space-3)]">
        {answered && state === 'confirmed' && <CalicoCat scene="success" move="cheer" />}
        <div role="status">
          <StatusBadge status={BADGE[state]}>{t(`${NS}.badge.${state}`)}</StatusBadge>
          <PageTitle className="mt-2">{t(`${NS}.title.${state}`, texts)}</PageTitle>
          <p className="mt-2 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
            {t(`${NS}.body.${state}${!answered && ['confirmed', 'declined'].includes(state) ? 'Before' : ''}`, texts)}
          </p>
        </div>

        <dl className="flex flex-col gap-[var(--space-2)] rounded-[var(--radius-lg)] bg-[var(--role-soft)] p-[var(--space-3)]">
          <Fact Icon={BookOpen} label={t(`${NS}.course`)}>{view.course?.name}</Fact>
          <Fact Icon={UserRound} label={t(`${NS}.student`)}>
            {student}
            {view.isGroup && <span className="block font-normal">{t(`${NS}.group`, { count: view.maxCapacity })}</span>}
          </Fact>
          <Fact Icon={CalendarDays} label={t(`${NS}.when`)}>
            {/* Only the first letter: "capitalize" would give "22 De Diciembre". */}
            <span className="block first-letter:uppercase">
              {formatDate(view.startTimestamp, { weekday: 'long', day: 'numeric', month: 'long', timeZone: BOGOTA })}
            </span>
            <span className="block font-normal">{t(`${NS}.hours`, { start: hour(view.startTimestamp), end: hour(view.endTimestamp) })}</span>
          </Fact>
          <Fact Icon={Video} label={t(`${NS}.modality`)}>{t(`${NS}.${view.locationType === 'Virtual' ? 'virtual' : 'inPerson'}`)}</Fact>
          {view.topicsToReview && (
            <Fact Icon={MessageSquareText} label={t(`${NS}.topics`)}>
              <span className="whitespace-pre-wrap font-normal">{view.topicsToReview}</span>
            </Fact>
          )}
        </dl>

        {state === 'pending'
          ? <TutorAnswer onAnswer={onAnswer} respondBy={view.respondBy} startDeclining={startDeclining} />
          : <Button asChild variant="secondary" className="w-full"><Link href={routes.TUTOR_MIS_TUTORIAS}>{t(`${NS}.goToSessions`)}</Link></Button>}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--app-body-bg)]" data-tone="tutor">
      <InvitationHeader backHref={routes.LANDING} backLabel={t(`${NS}.home`)} />
      <main className="mx-auto w-full max-w-[var(--form-narrow)] px-[var(--space-3)] py-[var(--space-4)]">
        <div className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-2)] sm:p-[var(--space-4)]">{body}</div>
      </main>
    </div>
  );
}
