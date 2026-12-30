'use client';

/**
 * SessionDetailView — Full session detail page (or modal) for tutors and students.
 *
 * Can be used as:
 * - Full page: /sessions/[id]/detail
 * - Modal: triggered from notifications or "View Details"
 *
 * Conditional rendering based on session status + user role:
 *   Pending              → full info + topics + attachments + the tutor confirms or declines (TutorAnswer)
 *   Accepted             → full info + topics + attachments + Cancel button (student/tutor)
 *   Completed             → full info + attachments
 *   Rejected / Canceled  → status message, plus what the session was for whoever took part;
 *                          declined by the tutor, the student who booked can book it again
 *
 * The badge reads the status like the lists do (sessionPhase): an accepted
 * session that is already over counts as finished. Once it is over the student
 * reviews it here (MyReview), which unlocks the material.
 *
 * Pending / Accepted sessions that have not started add the
 * RescheduleRequestPanel card: the tutor or the student who booked proposes
 * another time and the other one accepts or declines.
 *
 * Once a session starts, the NoShowPanel card lets the tutor or the student who
 * booked report that the other side did not come, and says how it was decided.
 *
 * From the confirmation until 48 hours after the end, SessionChatPanel lets the
 * tutor and the students write to each other ("espérame 5 minutos").
 *
 * Group sessions add the GroupSessionPanel card (seats, people, invitations).
 * Among the students only the one who booked can cancel; a guest gets
 * "Salir de la tutoría" instead, which frees their seat and nothing else.
 */

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Clock,
  User,
  GraduationCap,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  X,
  Star,
  LogOut,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { SessionInvitationService } from '../../services/core/SessionInvitationService';
import GroupSessionPanel from '../GroupSessionPanel/GroupSessionPanel';
import RescheduleRequestPanel from '../RescheduleRequest/RescheduleRequestPanel';
import NoShowPanel from '../NoShow/NoShowPanel';
import SessionChatPanel from '../SessionChat/SessionChatPanel';
import ContactCalicoLink from '../NoShow/ContactCalicoLink';
import { cancellationRuleFor } from '@/shared/sessions/cancellation';
import { studentDidNotShow } from '@/shared/sessions/no-show';
import { TUTOR_ANSWERS, canRebook, isResponseOverdue, tutorDidNotAnswer } from '@/shared/sessions/tutor-confirmation';
import { isChatOpen } from '@/shared/sessions/session-chat';
import { useAuth } from '../../context/SecureAuthContext';
import { TutoringSessionService } from '../../services/core/TutoringSessionService';
import DetailDialog from './DetailDialog';
import MyReview from './MyReview';
import SessionAttachments from './SessionAttachments';
import TutorAnswer from '../TutorAnswer/TutorAnswer';
import SessionMaterials from '../SessionMaterials/SessionMaterials';
import CancellationModal from '../CancellationModal/CancellationModal';
import StudentReviewModal from '../StudentReviewModal/StudentReviewModal';
import Link from 'next/link';
import { BackButton } from '@/components/ui/back-button';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { TutorChip } from '@/components/ui/tutor-chip';
import { PHASE_BADGE, canReviewSession, reviewOf, sessionPhase } from '../SessionsPanel/classifySessions';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import routes from '@/routes';

const NS = 'sessionDetailView';

// Sessions happen in Bogotá: dates and times are shown in its time zone,
// whatever the browser's. Only the first letter goes up ("Martes, 22 de
// diciembre de 2026"), not every word as CSS `capitalize` would do.
const BOGOTA = 'America/Bogota';
const capitalizeFirst = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

// ─── Main Component ──────────────────────────────────────────────────────────

export default function SessionDetailView({ sessionId, session: initialSession, isModal = false, onClose }) {
  const { user } = useAuth();
  const router = useRouter();
  const { t, formatCurrency, formatDate, formatDateTime } = useI18n();

  const [session, setSession] = useState(initialSession || null);
  const [loading, setLoading] = useState(!initialSession);
  const [error, setError] = useState(null);

  const [actionLoading, setActionLoading] = useState(null); // 'leave' | null
  const [actionError, setActionError] = useState(null);
  const [showCancellationModal, setShowCancellationModal] = useState(false);
  const [showStudentReviewModal, setShowStudentReviewModal] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const currentSessionId = sessionId || initialSession?.id || session?.id || null;

  // ─── Fetch session ─────────────────────────────────────────────────────────

  const loadSession = useCallback(async (force = false) => {
    if (initialSession && !force) {
      setSession(initialSession);
      setLoading(false);
      return;
    }
    if (!currentSessionId) return;
    if (!force) setLoading(true); // after a change the page stays, with its scroll
    setError(null);
    try {
      const data = await TutoringSessionService.getSessionById(currentSessionId);
      if (!data) {
        setError('notFound');
      } else {
        setSession(data);
      }
    } catch {
      setError('loadFailed');
    } finally {
      setLoading(false);
    }
  }, [currentSessionId, initialSession]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  // ─── Actions ───────────────────────────────────────────────────────────────

  const handleAnswer = async ({ answer, reason }) => {
    const { success, code } = answer === TUTOR_ANSWERS.CONFIRM
      ? await TutoringSessionService.acceptSession(currentSessionId)
      : await TutoringSessionService.rejectSession(currentSessionId, reason);
    // Answered meanwhile somewhere else: the new state says it better than an error.
    if (!success && code !== 'ALREADY_ANSWERED') return code || 'INTERNAL_ERROR';
    await loadSession(true);
    return null;
  };

  const handleCancelClick = () => {
    setShowCancellationModal(true);
  };

  const handleCancellationSuccess = async () => {
    setShowCancellationModal(false);
    if (isModal) {
      // The list behind reads its sessions again and moves this one to canceled.
      onClose?.();
    } else {
      await loadSession(true);
    }
  };

  // A guest of a group session leaves it: their seat is free again and the
  // session goes on for the rest. Nothing to refund — guests pay nothing.
  const handleLeave = async () => {
    setActionLoading('leave');
    setActionError(null);
    const res = await SessionInvitationService.leave(currentSessionId);
    setActionLoading(null);
    if (res.success) {
      setConfirmLeave(false);
      if (isModal) onClose?.();
      else router.push('/home/history');
    } else {
      setActionError(t(`groupSession.errors.${res.code === 'SESSION_STARTED' ? 'SESSION_STARTED' : 'LEAVE_FAILED'}`));
    }
  };

  const canCancel = () => {
    if (session.status === 'Canceled' || session.status === 'Completed') return false;
    return cancellationRuleFor({ role: isTutor ? 'tutor' : 'student', startTimestamp: session.startTimestamp }) !== null;
  };

  // ─── Derived state ─────────────────────────────────────────────────────────

  const isTutor = session?.tutorId === user?.uid;
  const isStudent = session?.participants?.some((p) => p.studentId === user?.uid);
  const isGroup = session?.sessionType === 'Group';
  // Student payloads of a group session say who booked it (`isOrganizer`).
  // Individual sessions carry no flag: their only student is the organiser.
  const isGuest = Boolean(isStudent && isGroup && session?.isOrganizer === false);
  const notStarted = session ? new Date(session.startTimestamp) > new Date() : false;

  const phase = session ? sessionPhase(session) : null;
  const closed = phase === 'canceled';
  // The files the student sent: theirs, and the tutor's while preparing it.
  const seesAttachments = isStudent || (isTutor && (session.status === 'Pending' || session.status === 'Accepted'));
  // What the student paid (whoever booked: guests of a group get no payments).
  const cost = session?.price ?? (isStudent ? session.payments?.[0]?.amount : null);

  const tone = isTutor ? 'tutor' : 'student'; // the page and the dialog are outside of both zones

  // Context-aware navigation
  const backUrl = isTutor ? '/tutor/mis-tutorias' : '/home/history';
  const backLabel = t(`${NS}.back.${isTutor ? 'tutor' : 'student'}`);
  const sessionDate = (d) => capitalizeFirst(formatDate(d, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: BOGOTA,
  }));
  const sessionTime = (d) => formatDateTime(d, { hour: '2-digit', minute: '2-digit', timeZone: BOGOTA });

  const backAction = isModal
    ? <Button tone={tone} onClick={onClose}>{t(`${NS}.close`)}</Button>
    : <Button asChild tone={tone}><Link href={backUrl}>{backLabel}</Link></Button>;
  const statusBadge = session && (
    <StatusBadge tone={tone} status={PHASE_BADGE[phase]}>
      {closed ? t(`${NS}.status.${session.status}`) : t(`sessionsPanel.phase.${phase}`)}
    </StatusBadge>
  );

  // Determine what to show
  const showFullDetail =
    session?.status === 'Pending' ||
    (session?.status === 'Accepted' && isTutor) ||
    (session?.status === 'Accepted' && isStudent) ||
    (session?.status === 'Completed' && (isTutor || isStudent));

  const showActions = session?.status === 'Pending' && isTutor && !isResponseOverdue(session);

  // Reciprocal review state (tutor → student, only present on tutor payloads).
  // Content-free: only { studentId, status } — never the stored rating/comment.
  // With no rows yet (sessions completed before the feature) the tutor can
  // still rate — the server creates the row on submit.
  const studentReviewStatus = session?.studentReviewStatus || [];
  const hasRatedAllStudents =
    studentReviewStatus.length > 0 &&
    studentReviewStatus.length >= (session?.participants?.length || 0) &&
    studentReviewStatus.every((r) => r.status === 'done');
  // Reported or confirmed: nobody rates a session that did not take place.
  const noShowOpen = Boolean(session?.noShows?.some((n) => n.status === 'Reported'));
  const tookPlace = !noShowOpen && !studentDidNotShow(session);
  const canRateStudents = isTutor && session?.status === 'Completed' && tookPlace;

  // ─── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    const loadingContent = (
      <div className="flex items-center justify-center p-8">
        <YarnLoader label={t(`${NS}.loading`)} />
      </div>
    );
    if (isModal) return <DetailDialog onClose={onClose}>{loadingContent}</DetailDialog>;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--calico-surface-session)]">
        {loadingContent}
      </div>
    );
  }

  if (error || !session) {
    const errorContent = (
      <div className="text-center max-w-md px-6 py-8">
        <AlertTriangle className="w-12 h-12 text-gray-300 mx-auto mb-4" />
        <h2 className="text-lg font-semibold text-gray-700 mb-2">{t(`${NS}.notFoundTitle`)}</h2>
        <p className="text-sm text-gray-500 mb-6">{error ? t(`${NS}.errors.${error}`) : t(`${NS}.notFoundBody`)}</p>
        {backAction}
      </div>
    );
    if (isModal) return <DetailDialog onClose={onClose}>{errorContent}</DetailDialog>;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--calico-surface-session)]">
        {errorContent}
      </div>
    );
  }

  // ─── Empty state for inaccessible sessions ──────────────────────────────

  if (!showFullDetail) {
    let messageKey = 'noAccess';
    const rebookable = canRebook(session, user?.uid);
    if (session.status === 'Accepted' && !isTutor && !isStudent) {
      messageKey = 'takenByOther';
    } else if (session.status === 'Rejected') {
      messageKey = rebookable ? 'rejectedStudent' : isTutor ? 'rejectedTutor' : 'rejected';
      if (tutorDidNotAnswer(session)) messageKey = `noResponse.${rebookable ? 'student' : isTutor ? 'tutor' : 'other'}`;
    } else if (session.status === 'Canceled') {
      messageKey = 'canceled';
    }
    const message = t(`${NS}.unavailable.${messageKey}`);

    const emptyContent = (
      <div className="text-center max-w-md px-6 py-8">
        <AlertTriangle className="w-12 h-12 text-gray-300 mx-auto mb-4" />
        <h2 className="text-lg font-semibold text-gray-700 mb-2">
          {closed && (isTutor || isStudent) ? t(`${NS}.unavailable.closed.${tutorDidNotAnswer(session) ? 'NoResponse' : session.status}`) : t(`${NS}.unavailable.title`)}
        </h2>
        <p className="text-sm text-gray-500 mb-2">{message}</p>
        {statusBadge}
        {closed && (isTutor || isStudent) && (
          <div className="mt-4 space-y-1 text-sm text-gray-700">
            <p className="font-semibold text-gray-900">{session.course?.name}</p>
            <p>{sessionDate(session.startTimestamp)}, {sessionTime(session.startTimestamp)} — {sessionTime(session.endTimestamp)}</p>
            <p>
              {isTutor
                ? (session.participants || []).map((p) => p.student?.name).filter(Boolean).join(', ')
                : session.tutor?.name}
            </p>
            {cost && <p>{t(`${NS}.cost`)}: {formatCurrency(cost)}</p>}
          </div>
        )}
        {/* Canceled because the tutor did not come: what Calico decided */}
        {session.status === 'Canceled' && (isTutor || isStudent) && (
          <div className="mt-6 text-left">
            <NoShowPanel session={session} isTutor={isTutor} />
          </div>
        )}
        {session.status === 'Rejected' && (isTutor || isStudent) && session.tutorResponseReason && (
          <div className="mt-4 rounded-[var(--radius-md)] bg-[var(--calico-slate-100)] p-3 text-left text-sm text-[var(--calico-ink)]">
            <p className="font-semibold">{t(`${NS}.declineReason.${isTutor ? 'tutor' : 'student'}`)}</p>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{session.tutorResponseReason}</p>
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {rebookable && (
            <Button asChild tone={tone}><Link href={routes.SESSION_REBOOK(session.id)}>{t('sessionsPanel.actions.rebook')}</Link></Button>
          )}
          {isStudent && session.rebookedTo && (
            <Button asChild tone={tone}><Link href={routes.SESSION_DETAIL(session.rebookedTo.id)}>{t(`${NS}.seeRebooked`)}</Link></Button>
          )}
          {rebookable || (isStudent && session.rebookedTo) ? (
            isModal
              ? <Button tone={tone} variant="secondary" onClick={onClose}>{t(`${NS}.close`)}</Button>
              : <Button asChild tone={tone} variant="secondary"><Link href={backUrl}>{backLabel}</Link></Button>
          ) : backAction}
        </div>
      </div>
    );
    if (isModal) return <DetailDialog onClose={onClose}>{emptyContent}</DetailDialog>;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--calico-surface-session)]">
        {emptyContent}
      </div>
    );
  }

  // ─── Full detail view ──────────────────────────────────────────────────────

  const modalContent = (
    <div className="bg-[var(--calico-surface-session)]" data-tone={tone}>
      <div className="max-w-2xl mx-auto px-4 py-8 sm:px-6">
        {/* Back link / Close button */}
        {isModal ? (
          <div className="mb-2 flex justify-end">
            <Button variant="text" size="sm" onClick={onClose}>
              {t(`${NS}.close`)}
              <X aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <BackButton href={backUrl} label={backLabel} className="mb-4" />
        )}

        {/* Header */}
        <div className="flex items-start justify-between gap-3 flex-wrap mb-6">
          <div>
            <PageTitle as={isModal ? "h2" : "h1"}>
              {t(`${NS}.title.${isStudent ? 'student' : 'tutor'}`)}
            </PageTitle>
            <p className="text-sm text-gray-500 mt-1">
              {t(`${NS}.ref.${isStudent ? 'student' : 'tutor'}`, { id: (sessionId || session?.id || '').slice(0, 8) })}
            </p>
          </div>
          {statusBadge}
        </div>

        {/* Contextual banners */}
        {session.status === 'Accepted' && phase !== 'ended' && isTutor && (
          <div className="flex items-center gap-3 rounded-xl bg-green-50 border border-green-200 p-4 mb-6">
            <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
            <p className="text-sm text-green-800 font-medium">
              {t(`${NS}.banners.acceptedTutor`)}
            </p>
          </div>
        )}
        {session.status === 'Pending' && isStudent && (
          <div className="flex items-center gap-3 rounded-xl bg-yellow-50 border border-yellow-200 p-4 mb-6">
            <Clock className="w-5 h-5 text-yellow-600 shrink-0" />
            <p className="text-sm text-yellow-800 font-medium">
              {t(`${NS}.banners.pendingStudent`)}
            </p>
          </div>
        )}
        {session.status === 'Accepted' && phase !== 'ended' && isStudent && (
          <div className="flex items-center gap-3 rounded-xl bg-green-50 border border-green-200 p-4 mb-6">
            <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
            <p className="text-sm text-green-800 font-medium">
              {t(`${NS}.banners.acceptedStudent`)}
            </p>
          </div>
        )}
        {(session.status === 'Completed' || phase === 'ended') && isStudent && tookPlace && (
          <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 mb-6 space-y-1">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
              <p className="text-sm text-blue-800 font-medium">
                {t(`${NS}.banners.completedStudent`)}
              </p>
            </div>
            <ContactCalicoLink sessionId={session.id} />
          </div>
        )}
        {canRateStudents && (
          <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl bg-blue-50 border border-blue-200 p-4 mb-6">
            <div className="flex items-center gap-3 min-w-0">
              <Star className="w-5 h-5 text-blue-600 shrink-0" />
              <p className="text-sm text-blue-800 font-medium">
                {t(`${NS}.banners.${hasRatedAllStudents ? 'ratedAll' : 'rateStudent'}`)}
              </p>
            </div>
            <Button onClick={() => setShowStudentReviewModal(true)}>
              {t(`${NS}.rate.${hasRatedAllStudents
                ? 'edit'
                : (session.participants?.length || 0) > 1
                ? 'students'
                : 'student'}`)}
            </Button>
          </div>
        )}

        {/* First thing on the page: the student is waiting for it */}
        {showActions && (
          <div className="mb-6 rounded-[var(--radius-lg)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)]">
            <p className="mb-[var(--space-2)] text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)]">{t('tutorResponse.title.pending')}</p>
            <TutorAnswer onAnswer={handleAnswer} respondBy={session.tutorResponseDeadline} />
          </div>
        )}

        {/* Content cards */}
        <div className="space-y-4">
          {/* Person info — tutors see student, students see tutor */}
          {isTutor && (
            <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                {t(`${NS}.people.${(session.participants?.length || 0) > 1 ? 'students' : 'student'}`)}
              </h3>
              <div className="space-y-3">
                {(session.participants || []).map((p) => (
                  <div key={p.studentId} className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-orange-50 flex items-center justify-center text-[var(--calico-orange-text)]">
                      <User className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 truncate">{p.student?.name || t(`${NS}.people.student`)}</p>
                      {/* Private student rating (estilo Uber) — tutors see ONLY the
                          star average, never the count nor the comments. null = "Nuevo". */}
                      {typeof p.student?.studentRating === 'number' ? (
                        <p className="text-xs text-gray-600 flex items-center gap-1 mt-0.5">
                          <Star className="w-3.5 h-3.5 text-yellow-500 fill-yellow-500" />
                          <span className="font-semibold">{p.student.studentRating.toFixed(1)}</span>
                        </p>
                      ) : p.student?.studentRating === null ? (
                        <span className="inline-block text-[10px] font-semibold uppercase tracking-wide bg-blue-50 text-blue-700 rounded-full px-2 py-0.5 mt-0.5">
                          {t(`${NS}.people.newBadge`)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {isStudent && (
            <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">{t(`${NS}.people.tutor`)}</h3>
              <TutorChip
                tutorId={session.tutorId}
                name={session.tutor?.name || t(`${NS}.people.tutor`)}
                photoUrl={session.tutor?.profilePictureUrl}
              />
            </div>
          )}

          {/* The student's own review: leaving it unlocks the material below */}
          {isStudent && canReviewSession(session) && (
            <MyReview session={session} user={user} onOpenChange={setReviewing} onChanged={() => loadSession(true)} />
          )}

          {/* Chat between tutor and students */}
          {(isTutor || isStudent) && isChatOpen(session) && (
            <SessionChatPanel session={session} isTutor={isTutor} />
          )}

          {/* Group: seats, people and (for whoever booked) the invitations */}
          {isGroup && (isTutor || isStudent) && (
            <GroupSessionPanel
              session={session}
              isTutor={isTutor}
              userId={user?.uid}
              onChanged={() => loadSession(true)}
            />
          )}

          {/* Change of time by agreement: the open proposal, or the form to make one */}
          {(isTutor || isStudent) && (session.status === 'Pending' || session.status === 'Accepted') && (
            <RescheduleRequestPanel
              session={session}
              isTutor={isTutor}
              onChanged={() => loadSession(true)}
            />
          )}

          {/* "No llegó": report it, or how the report ended */}
          {(isTutor || isStudent) && (session.status === 'Accepted' || session.status === 'Completed') && (
            <NoShowPanel session={session} isTutor={isTutor} onChanged={() => loadSession(true)} />
          )}

          {/* Course + Schedule */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">{t(`${NS}.session`)}</h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-orange-50 flex items-center justify-center text-[var(--calico-orange-text)]">
                  <GraduationCap className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="font-semibold text-gray-900">{session.course?.name}</p>
                  {session.course?.code && <p className="text-xs text-gray-400">{session.course.code}</p>}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-orange-50 flex items-center justify-center text-[var(--calico-orange-text)]">
                  <Calendar className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="font-semibold text-gray-900">
                    {sessionDate(session.startTimestamp)}
                  </p>
                  <p className="text-sm text-[var(--calico-orange-text)]">
                    {sessionTime(session.startTimestamp)} — {sessionTime(session.endTimestamp)}
                  </p>
                </div>
              </div>

              {session.googleMeetLink && (
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600">
                    <GraduationCap className="w-4.5 h-4.5" />
                  </div>
                  <a
                    href={session.googleMeetLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-blue-600 hover:underline"
                  >
                    {t(`${NS}.joinMeet`)}
                  </a>
                </div>
              )}

              {/* Cost */}
              {cost && (
                <div className="flex items-center gap-3 pt-2">
                  <div className="w-9 h-9 rounded-lg bg-green-50 flex items-center justify-center text-green-600">
                    <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">{formatCurrency(cost)}</p>
                    <p className="text-xs text-gray-400">{t(`${NS}.cost`)}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Cancellation Policy */}
          {session.status !== 'Canceled' && session.status !== 'Completed' && !isGuest && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
              <p className="text-xs font-semibold text-yellow-900 mb-1">
                {t(`${NS}.policy.title`)}
              </p>
              <p className="text-xs text-yellow-800">
                {t(`${NS}.policy.${isTutor ? 'tutor' : 'student'}`)}
              </p>
            </div>
          )}

          {/* Topics to review */}
          {session.topicsToReview && (
            <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                {t(`${NS}.topics.${isStudent ? 'student' : 'tutor'}`)}
              </h3>
              <p className="text-sm text-gray-700 whitespace-pre-wrap break-words leading-relaxed">
                {session.topicsToReview}
              </p>
            </div>
          )}

          {seesAttachments && <SessionAttachments sessionId={session.id} canUpload={isStudent} />}

          {/* Reads its files again when the review changes: that is what unlocks them. */}
          <SessionMaterials key={reviewOf(session, user?.uid)?.comment ?? ''} sessionId={session.id} />
        </div>

        {/* Guest of a group session: leave instead of cancel */}
        {isGuest && ['Pending', 'Accepted'].includes(session.status) && notStarted && (
          <div className="mt-6 space-y-3">
            {actionError && (
              <p role="alert" className="text-sm text-[var(--calico-danger-strong)]">{actionError}</p>
            )}
            {confirmLeave ? (
              <div className="rounded-xl border border-[var(--calico-slate-200)] bg-white p-4 space-y-3">
                <p className="text-sm text-gray-700">{t('groupSession.leave.confirm')}</p>
                <div className="flex flex-col-reverse sm:flex-row gap-2">
                  <Button variant="secondary" className="flex-1" disabled={actionLoading === 'leave'} onClick={() => setConfirmLeave(false)}>
                    {t('groupSession.leave.stay')}
                  </Button>
                  <Button variant="danger" className="flex-1" disabled={actionLoading === 'leave'} onClick={handleLeave}>
                    {actionLoading === 'leave' ? t('groupSession.leave.leaving') : t('groupSession.leave.confirmCta')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="secondary" className="w-full" onClick={() => setConfirmLeave(true)}>
                <LogOut aria-hidden="true" />
                {t('groupSession.leave.cta')}
              </Button>
            )}
            <p className="text-xs text-gray-500 text-center">{t('groupSession.leave.hint')}</p>
          </div>
        )}

        {/* Cancel button: the student who booked, confirmed or not yet; the tutor, once they confirmed */}
        {((isStudent && !isGuest && ['Pending', 'Accepted'].includes(session.status)) || (isTutor && session.status === 'Accepted')) && (
          <div className="mt-6">
            {canCancel() ? (
              <Button variant="danger" className="w-full" onClick={handleCancelClick}>
                <XCircle aria-hidden="true" />
                {t(`${NS}.actions.cancel`)}
              </Button>
            ) : (
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-center">
                <p className="text-sm text-yellow-800">
                  {t(`${NS}.actions.${isTutor ? 'cannotCancelTutor' : 'cannotCancel'}`)}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cancellation Modal */}
      {showCancellationModal && (
        <CancellationModal
          isOpen={showCancellationModal}
          onClose={() => setShowCancellationModal(false)}
          session={session}
          onCancellationSuccess={handleCancellationSuccess}
          currentUser={user}
        />
      )}

      {/* Rate-students Modal (tutor → student, private) */}
      {showStudentReviewModal && (
        <StudentReviewModal
          session={session}
          onClose={() => setShowStudentReviewModal(false)}
          onSubmitted={() => loadSession(true)}
        />
      )}
    </div>
  );

  if (!isModal) return modalContent;
  // Escape belongs to the window on top, if one is open.
  return (
    <DetailDialog onClose={onClose} escapeCloses={!showCancellationModal && !showStudentReviewModal && !reviewing}>
      {modalContent}
    </DetailDialog>
  );
}
