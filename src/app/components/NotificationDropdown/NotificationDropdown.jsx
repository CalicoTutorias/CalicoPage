"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Bell,
  X,
  Check,
  Clock,
  User,
  Calendar,
  MessageSquare,
  AlertCircle,
  CheckCircle,
  XCircle,
  CreditCard,
  Star,
  BadgeCheck,
  Users,
  Lightbulb,
} from "lucide-react";
import { NotificationService } from "../../services/core/NotificationService";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { useAuth } from "../../context/SecureAuthContext";
import { useI18n } from "../../../lib/i18n";
import { useNotificationContext } from "../../context/NotificationContext";
import SessionDetailView from "../SessionDetailView/SessionDetailView";
import "./NotificationDropdown.css";
import { useRouter } from "next/navigation";
import routes from "../../../routes";
import { UNIVERSITY_VERIFICATION_TYPE } from "@/shared/universities/universities";
import { Button } from '@/components/ui/button';

/** Group tutoring sessions: invitations and people joining or leaving. */
const GROUP_TYPES = new Set([
  'session_invitation',
  'session_invitation_accepted',
  'session_invitation_declined',
  'student_joined_group',
  'student_left_group',
]);

/** Prepaid hour packages: bought, about to expire, expired, refunded, moved to another tutor. */
const PACKAGE_TYPES = new Set([
  'package_purchased', 'package_expiring', 'package_expired', 'package_refunded', 'package_tutor_changed',
]);
/** The ones that leave the student with hours to book. */
const PACKAGE_BOOK_TYPES = new Set(['package_purchased', 'package_expiring', 'package_tutor_changed']);

/** A change of time by agreement: proposed, answered, withdrawn, or done (guests). */
const RESCHEDULE_TYPES = new Set([
  'reschedule_requested',
  'reschedule_accepted',
  'reschedule_declined',
  'reschedule_withdrawn',
  'session_rescheduled',
]);

/** What the tutor answered to a paid session, or the new booking after a no. The body is translated from `metadata`. */
const TUTOR_ANSWER_KEYS = { session_accepted: 'confirmed', session_rejected: 'declined', session_tutor_timeout: 'timeout', session_rebooked: 'rebooked' };
/** The tutor cannot, or did not answer: whoever booked has to choose again. */
const REBOOK_TYPES = new Set(['session_rejected', 'session_tutor_timeout']);

/** "No llegó" (plan F7-A). Same strings as NO_SHOW_TYPES in notification.service. */
const NO_SHOW_TYPES = new Set(['no_show_reported', 'no_show_decided']);

/** Chat of a session: someone wrote, or (admins) a message to review. Same strings as CHAT_TYPES in notification.service. */
const CHAT_MESSAGE_TYPE = 'session_chat_message';
const CHAT_ALERT_TYPE = 'session_chat_alert';

/**
 * "Pide esta materia" (plan F9.2): students are waiting for a course the tutor
 * could teach. Same string as COURSE_RECRUIT_TYPE in notification.service.
 */
const COURSE_RECRUIT_TYPE = 'course_recruit_invite';

/** New semester (plan F9.8). Same string as SEMESTER_RESTART_TYPE in notification.service. */
const SEMESTER_RESTART_TYPE = 'semester_restart';

/** Admins: a repaso starts soon without enough students. Same string as in notification.service. */
const EVENT_BELOW_MINIMUM_TYPE = 'event_below_minimum';

export default function NotificationDropdown() {
  const { user } = useAuth();
  const { t, locale, formatDate, formatDateTime } = useI18n();
  const { notifications, unreadCount, updateNotifications } = useNotificationContext();
  const [isOpen, setIsOpen] = useState(false);
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [showTutorSessionModal, setShowTutorSessionModal] = useState(false);
  const [selectedSession, setSelectedSession] = useState(null);
  const dropdownRef = useRef(null);
  const router = useRouter();

  const isTutor = user?.isTutor ?? false;

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const requestNotificationPermission = async () => {
    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        return;
      }
      if (Notification.permission !== 'denied') {
        try {
          await Notification.requestPermission();
        } catch (error) {
          console.error('Error requesting notification permission:', error);
        }
      }
    }
  };

  const showBrowserNotification = (title, options = {}) => {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, {
          icon: '/icon.png',
          ...options,
        });
      } catch (error) {
        console.error('Error showing notification:', error);
      }
    }
  };

  useEffect(() => {
    requestNotificationPermission();
  }, []);

  useEffect(() => {
    const newUnread = notifications.filter(n => !n.isRead);
    if (newUnread.length > 0) {
      const latestUnread = newUnread[0];
      showBrowserNotification('Nueva notificación', {
        body: latestUnread.message,
        tag: 'notification-' + latestUnread.id,
      });
    }
  }, [unreadCount]);

  const markAsRead = async (notificationId) => {
    try {
      await NotificationService.markNotificationAsRead(notificationId);
      const updatedNotifications = notifications.map(notification => 
        notification.id === notificationId 
          ? { ...notification, isRead: true }
          : notification
      );
      updateNotifications(updatedNotifications);
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const getSessionData = async (sessionId) => {
    try {
      return await TutoringSessionService.getSessionById(sessionId);
    } catch (error) {
      console.error('Error getting session data:', error);
      return null;
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await NotificationService.markAllAsRead();
      const updatedNotifications = notifications.map(n => ({ ...n, isRead: true }));
      updateNotifications(updatedNotifications);
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
    }
  };

  const getNotificationIcon = (type) => {
    if (GROUP_TYPES.has(type)) {
      return <Users size={16} className="text-[var(--calico-orange-text)]" />;
    }
    if (type === 'session_accepted') return <CheckCircle size={16} className="text-[var(--calico-green-success-dark)]" />;
    if (REBOOK_TYPES.has(type)) return <XCircle size={16} className="text-[var(--calico-danger-strong)]" />;
    if (type === 'session_reassigned' || type === 'session_rebooked' || RESCHEDULE_TYPES.has(type)) {
      return <Calendar size={16} className="text-[var(--calico-info-text)]" />;
    }
    if (NO_SHOW_TYPES.has(type) || type === EVENT_BELOW_MINIMUM_TYPE || type === SEMESTER_RESTART_TYPE) {
      return <AlertCircle size={16} className="text-[var(--calico-orange-text)]" />;
    }
    if (type === CHAT_MESSAGE_TYPE) {
      return <MessageSquare size={16} className="text-[var(--calico-info-text)]" />;
    }
    if (type === CHAT_ALERT_TYPE) {
      return <AlertCircle size={16} className="text-[var(--calico-orange-text)]" />;
    }
    if (type === UNIVERSITY_VERIFICATION_TYPE) {
      return <BadgeCheck size={16} className="text-[var(--calico-green-success-dark)]" />;
    }
    if (type === COURSE_RECRUIT_TYPE) {
      return <Lightbulb size={16} className="text-[var(--calico-blue-tutor)]" />;
    }
    if (isTutor) {
      switch (type) {
        case 'pending_session_request':
          return <Clock className="notification-icon pending" />;
        case 'session_confirmed':
          return <Calendar className="notification-icon reminder" />;
        case 'session_reminder':
          return <Calendar className="notification-icon reminder" />;
        case 'student_review_reminder':
        case 'review_received':
          return <Star className="notification-icon reminder" />;
        case 'availability_reminder':
          return <AlertCircle className="notification-icon pending" />;
        case 'message':
        case 'tutor_message':
          return <MessageSquare className="notification-icon message" />;
        default:
          return <Bell className="notification-icon default" />;
      }
    } else {
      switch (type) {
        case 'availability_reminder':
          return <AlertCircle size={16} className="text-red-600" />;
        case 'session_cancelled':
          return <AlertCircle size={16} className="text-orange-600" />;
        case 'payment_reminder':
          return <CreditCard size={16} className="text-blue-600" />;
        case 'review_reminder':
        case 'review_received':
          return <Star size={16} className="text-[var(--calico-orange)]" />;
        case 'tutor_message':
          return <MessageSquare size={16} className="text-purple-600" />;
        default:
          return <Bell size={16} className="text-gray-600" />;
      }
    }
  };

  const getNotificationTypeLabel = (type) => {
    if (GROUP_TYPES.has(type)) return t(`notifications.group.${type}`);
    if (PACKAGE_TYPES.has(type)) return t(`notifications.package.${type}`);
    if (RESCHEDULE_TYPES.has(type)) return t(`notifications.reschedule.${type}`);
    if (NO_SHOW_TYPES.has(type)) return t(`notifications.noShow.${type}`);
    if (type === CHAT_MESSAGE_TYPE || type === CHAT_ALERT_TYPE) return t(`notifications.chat.${type}`);
    if (type === EVENT_BELOW_MINIMUM_TYPE) return t('notifications.admin.eventBelowMinimum');
    if (TUTOR_ANSWER_KEYS[type]) return t(`notifications.tutorAnswer.${TUTOR_ANSWER_KEYS[type]}`);
    if (type === 'review_received') return t('notifications.common.reviewReceived');
    if (type === 'session_reassigned') return t('notifications.common.sessionReassigned');
    if (type === UNIVERSITY_VERIFICATION_TYPE) return t('notifications.common.universityVerification');
    if (type === COURSE_RECRUIT_TYPE) return t('notifications.tutor.courseRecruit');
    if (type === SEMESTER_RESTART_TYPE) return t('notifications.tutor.semesterRestart');
    if (isTutor) {
      switch (type) {
        case 'pending_session_request':
          return t('notifications.tutor.pendingSessionRequest');
        case 'session_confirmed':
          return t('notifications.tutor.sessionConfirmed');
        case 'session_reminder':
          return t('notifications.tutor.sessionReminder');
        case 'student_review_reminder':
          return t('notifications.tutor.studentReviewReminder');
        case 'availability_reminder':
          return t('notifications.tutor.availabilityReminder');
        case 'message':
        case 'tutor_message':
          return t('notifications.tutor.message');
        default:
          return t('notifications.common.notification');
      }
    } else {
      switch (type) {
        case 'availability_reminder':
          return t('notifications.tutor.availabilityReminder');
        case 'session_cancelled':
          return t('notifications.student.sessionCancelled');
        case 'payment_reminder':
          return t('notifications.student.paymentReminder');
        case 'review_reminder':
          return t('notifications.student.reviewReminder');
        case 'tutor_message':
          return t('notifications.student.tutorMessage');
        default:
          return t('notifications.common.notification');
      }
    }
  };

  // El cuerpo guardado en BD está en español. Para los tipos que traen sus
  // datos en `metadata`, se traduce aquí con el idioma del usuario; el resto
  // sigue mostrando `message` tal cual.
  const getNotificationBody = (notification) => {
    if (notification.type === UNIVERSITY_VERIFICATION_TYPE) {
      return t('notifications.common.universityVerificationBody');
    }
    if (notification.type === 'availability_reminder' && notification.metadata?.email) {
      const key = notification.metadata.mailboxHint === 'gmail_promotions'
        ? 'notifications.tutor.availabilityReminderBodyGmail'
        : 'notifications.tutor.availabilityReminderBodyOther';
      return t(key, { email: notification.metadata.email });
    }
    if ((notification.type === CHAT_MESSAGE_TYPE || notification.type === CHAT_ALERT_TYPE) && notification.metadata?.senderName) {
      const { senderName: sender, courseName: course } = notification.metadata;
      return t(`notifications.chat.${notification.type === CHAT_ALERT_TYPE ? 'alertBody' : 'messageBody'}`, { sender, course });
    }
    if (notification.type === SEMESTER_RESTART_TYPE) return t('notifications.tutor.semesterRestartBody');
    if (notification.type === COURSE_RECRUIT_TYPE && notification.metadata?.courseName) {
      const { courseName: course, courseCode: code, waiting, email } = notification.metadata;
      const count = Number(waiting) || 0;
      const body = t(`notifications.tutor.courseRecruitBody_${count === 1 ? 'one' : 'other'}`, { count, course, code });
      return email ? `${body} ${t('notifications.tutor.courseRecruitEmail', { email })}` : body;
    }
    if (notification.type === EVENT_BELOW_MINIMUM_TYPE && notification.metadata?.title) {
      const { title, confirmed, min, startsAt } = notification.metadata;
      return t('notifications.admin.eventBelowMinimumBody', {
        title, confirmed, min, date: formatDate(startsAt, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' }),
      });
    }
    if (TUTOR_ANSWER_KEYS[notification.type] && notification.metadata?.courseName) {
      const { courseName: course, tutorName: tutor, startTimestamp, canRebook, alternatives, until } = notification.metadata;
      let key = TUTOR_ANSWER_KEYS[notification.type];
      if (REBOOK_TYPES.has(notification.type) && !canRebook) key += 'Guest';
      else if (key === 'timeout' && !(alternatives > 0)) key = 'timeoutNone';
      return t(`notifications.tutorAnswer.body.${key}`, {
        course, tutor, date: formatDate(startTimestamp, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' }),
        until: until ? formatDateTime(until, { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }) : '',
      });
    }
    if (notification.type === 'payment_confirmed' && notification.metadata?.awaitingTutor) {
      return t('notifications.student.paymentAwaitingTutorBody', { course: notification.metadata.courseName });
    }
    if (notification.type === 'session_reassigned' && notification.metadata?.courseName) {
      const { courseName: course, toTutorName: tutor, awaitingTutor } = notification.metadata;
      return isTutor
        ? t('notifications.tutor.sessionReassignedBody', { course })
        : t(`notifications.student.${awaitingTutor ? 'sessionReassignedPendingBody' : 'sessionReassignedBody'}`, { course, tutor });
    }
    return notification.message;
  };

  const formatTimeAgo = (date) => {
    if (!date) return '';
    const toDate = (v) => {
      if (!v) return null;
      if (typeof v === 'string' || typeof v === 'number') return new Date(v);
      if (v.toDate) return v.toDate();
      try { return new Date(v); } catch { return null; }
    };
    const notificationDate = toDate(date);
    if (!notificationDate) return '';
    
    const now = new Date();
    const diffInSeconds = Math.floor((now - notificationDate) / 1000);

    if (diffInSeconds < 60) {
      return t('notifications.timeAgo.justNow');
    } else if (diffInSeconds < 3600) {
      const minutes = Math.floor(diffInSeconds / 60);
      return t('notifications.timeAgo.minutesAgo', { count: minutes });
    } else if (diffInSeconds < 86400) {
      const hours = Math.floor(diffInSeconds / 3600);
      return t('notifications.timeAgo.hoursAgo', { count: hours });
    } else if (diffInSeconds < 604800) {
      const days = Math.floor(diffInSeconds / 86400);
      return t('notifications.timeAgo.daysAgo', { count: days });
    } else {
      const localeStr = locale === 'en' ? 'en-US' : 'es-ES';
      return notificationDate.toLocaleDateString(localeStr);
    }
  };

  const handleNotificationClick = async (notification) => {
    if (!notification.isRead) {
      markAsRead(notification.id);
    }

    // A review is always for a tutor, whichever way they are using the app now,
    // and may come from a repaso, which has no session to open.
    // Same for students and tutors: the university email lives on the profile.
    if (notification.type === UNIVERSITY_VERIFICATION_TYPE) {
      setIsOpen(false);
      router.push(`${routes.PROFILE}#${routes.UNIVERSITY_EMAIL_ANCHOR}`);
      return;
    }

    // The repaso's admin page: wait for more students, or cancel it.
    if (notification.type === EVENT_BELOW_MINIMUM_TYPE) {
      setIsOpen(false);
      if (notification.metadata?.eventId) router.push(routes.ADMIN_EVENT_DETAIL(notification.metadata.eventId));
      return;
    }

    if (notification.type === CHAT_MESSAGE_TYPE) {
      setIsOpen(false);
      if (notification.sessionId) router.push(routes.SESSION_CHAT(notification.sessionId));
      return;
    }
    // The admin list, with only the chats waiting for a review.
    if (notification.type === CHAT_ALERT_TYPE) {
      setIsOpen(false);
      router.push(routes.ADMIN_SESSIONS_CHAT_ALERTS);
      return;
    }

    // New semester: the first steps, on the tutor home.
    if (notification.type === SEMESTER_RESTART_TYPE) {
      setIsOpen(false);
      router.push(routes.TUTOR_FIRST_STEPS);
      return;
    }

    // Students are waiting for a course: "Mis materias" with it ready to request,
    // whichever mode the tutor is in.
    if (notification.type === COURSE_RECRUIT_TYPE) {
      setIsOpen(false);
      const courseId = notification.metadata?.courseId;
      router.push(courseId ? routes.TUTOR_COURSES_REQUEST(courseId) : routes.TUTOR_COURSES);
      return;
    }

    // Group sessions. An invitation opens its own page (the user is not in the
    // session yet); the rest open the session they are about.
    if (notification.type === 'session_invitation') {
      setIsOpen(false);
      if (notification.metadata?.invitationId) router.push(routes.INVITATION(notification.metadata.invitationId));
      return;
    }
    // Declined or unanswered: whoever booked chooses again there. The rest is explained in the detail.
    if (REBOOK_TYPES.has(notification.type) || notification.type === 'session_rebooked') {
      setIsOpen(false);
      if (!notification.sessionId) return;
      router.push(REBOOK_TYPES.has(notification.type) && notification.metadata?.canRebook
        ? routes.SESSION_REBOOK(notification.sessionId)
        : routes.SESSION_DETAIL(notification.sessionId));
      return;
    }
    // A change of time is answered on the session's own page; a no-show is
    // explained there too.
    if (RESCHEDULE_TYPES.has(notification.type) || NO_SHOW_TYPES.has(notification.type)) {
      setIsOpen(false);
      if (notification.sessionId) router.push(routes.SESSION_DETAIL(notification.sessionId));
      return;
    }
    if (PACKAGE_TYPES.has(notification.type)) {
      setIsOpen(false);
      // Only the buyer has something to do: book, in the calendar of their
      // tutor. The notices from before the ids have nowhere precise to go.
      const { tutorId, courseId } = notification.metadata ?? {};
      if (!isTutor && PACKAGE_BOOK_TYPES.has(notification.type)) {
        router.push(tutorId ? routes.TUTOR_DETAIL(tutorId, { courseId }) : routes.SEARCH_TUTORS);
      }
      return;
    }
    if (GROUP_TYPES.has(notification.type)) {
      const groupSession = notification.sessionId ? await getSessionData(notification.sessionId) : null;
      if (groupSession) {
        setSelectedSession(groupSession);
        if (groupSession.tutorId === user?.uid) setShowTutorSessionModal(true);
        else setShowSessionModal(true);
      }
      setIsOpen(false);
      return;
    }

    if (notification.type === 'review_received') {
      setIsOpen(false);
      // Already on Statistics: pushing the same #anchor again would not scroll.
      const section = document.getElementById(routes.TUTOR_REVIEWS_ANCHOR);
      if (section) section.scrollIntoView({ behavior: 'smooth' });
      else router.push(routes.TUTOR_STATISTICS_REVIEWS);
      return;
    }

    if (isTutor) {
      switch (notification.type) {
        // The detail holds both answers: confirm or decline.
        case 'pending_session_request':
        case 'session_confirmed':
          const tutorSessionData = await getSessionData(notification.sessionId);
          if (tutorSessionData) {
            setSelectedSession(tutorSessionData);
            setShowTutorSessionModal(true);
            setIsOpen(false);
          }
          break;
        case 'student_review_reminder': {
          // Open the session detail — it hosts the "Calificar estudiante" flow
          const completedSessionData = await getSessionData(notification.sessionId);
          if (completedSessionData) {
            setSelectedSession(completedSessionData);
            setShowTutorSessionModal(true);
            setIsOpen(false);
          }
          break;
        }
        case 'session_reminder':
        case 'availability_reminder':
          router.push(routes.TUTOR_DISPONIBILIDAD);
          setIsOpen(false);
          break;
        case 'message':
        case 'tutor_message':
          router.push(routes.TUTOR_DISPONIBILIDAD);
          setIsOpen(false);
          break;
        default:
          setIsOpen(false);
      }
    } else {
      switch (notification.type) {
        // El recordatorio de horario es para tutores; si lo abren en modo
        // estudiante, igual los llevamos a su disponibilidad.
        case 'availability_reminder':
          router.push(routes.TUTOR_DISPONIBILIDAD);
          setIsOpen(false);
          break;
        case 'session_accepted':
          const sessionData = await getSessionData(notification.sessionId);
          if (sessionData) {
            setSelectedSession(sessionData);
            setShowSessionModal(true);
            setIsOpen(false);
          }
          break;
        case 'session_cancelled':
          router.push(routes.SEARCH_TUTORS);
          setIsOpen(false);
          break;
        case 'payment_reminder':
          router.push(routes.HISTORY);
          setIsOpen(false);
          break;
        case 'review_reminder':
          router.push(routes.HISTORY);
          setIsOpen(false);
          break;
        case 'tutor_message':
          router.push(routes.HISTORY);
          setIsOpen(false);
          break;
        default:
          setIsOpen(false);
      }
    }
  };

  return (
    <div className="notification-dropdown-container" ref={dropdownRef}>
      {/* eslint-disable-next-line no-restricted-syntax -- the bell is part of the navigation bar */}
      <button
        className="notification-btn"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={
          unreadCount > 0
            ? t('notifications.ariaLabelUnread', { count: unreadCount })
            : t('notifications.ariaLabel')
        }
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="notification-badge" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <div className={`notification-dropdown ${isTutor ? 'notification-dropdown--tutor' : 'notification-dropdown--student'}`}>
          <div className="notification-header">
            <h3 className="notification-title">
              <Bell size={18} />
              {t('notifications.title')}
            </h3>
            <div className="notification-actions">
              {unreadCount > 0 && (
                <Button
                  variant="icon" size="sm" aria-label={t('notifications.markAllAsRead')}
                  onClick={handleMarkAllAsRead}
                  title={t('notifications.markAllAsRead')}
                >
                  <Check aria-hidden="true" />
                </Button>
              )}
              <Button
                variant="icon" size="sm" aria-label={t('notifications.close')}
                onClick={() => setIsOpen(false)}
                title={t('notifications.close')}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="notification-list">
            {notifications.length === 0 ? (
              <div className="notification-empty">
                <Bell size={32} />
                <p>{t('notifications.empty')}</p>
                <span>{t('notifications.emptyDescription')}</span>
              </div>
            ) : (
              notifications.map((notification) => (
                <div 
                  key={notification.id}
                  className={`notification-item ${!notification.isRead ? 'unread' : ''}`}
                  onClick={() => handleNotificationClick(notification)}
                >
                  <div className="notification-icon-container">
                    {getNotificationIcon(notification.type)}
                  </div>
                  
                  <div className="notification-content">
                    <div className="notification-header-item">
                      <span className="notification-type">
                        {getNotificationTypeLabel(notification.type)}
                      </span>
                      <span className="notification-time">
                        {formatTimeAgo(notification.createdAt || notification.timestamp)}
                      </span>
                    </div>
                    
                    <p className="notification-message">
                      {getNotificationBody(notification)}
                    </p>
                    
                    {(notification.studentName || notification.tutorName) && (
                      <div className="notification-student">
                        <User size={14} />
                        <span>{isTutor ? notification.studentName : notification.tutorName}</span>
                      </div>
                    )}
                  </div>
                  
                  {!notification.isRead && (
                    <div className="notification-unread-indicator"></div>
                  )}
                </div>
              ))
            )}
          </div>

          {!isTutor && notifications.length > 0 && (
            <div className="notification-footer">
              <Button
                variant="link" className="w-full py-2"
                onClick={() => {
                  router.push(routes.HISTORY);
                  setIsOpen(false);
                }}
              >
                {t('notifications.viewAll')}
              </Button>
            </div>
          )}
        </div>
      )}

      {!isTutor && showSessionModal && selectedSession && (
        <SessionDetailView
          session={selectedSession}
          isModal={true}
          onClose={() => {
            setShowSessionModal(false);
            setSelectedSession(null);
          }}
        />
      )}

      {isTutor && showTutorSessionModal && selectedSession && (
        <SessionDetailView
          session={selectedSession}
          isModal={true}
          onClose={() => {
            setShowTutorSessionModal(false);
            setSelectedSession(null);
          }}
        />
      )}
    </div>
  );
}