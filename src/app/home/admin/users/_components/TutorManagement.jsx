'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X, AlertOctagon, RotateCcw, Mail, Plus, Search, EyeOff, ImageOff, ExternalLink, FileText } from 'lucide-react';
import { AdminService } from '@/app/services/core/AdminService';
import { Button } from '@/components/ui/button-admin';
import { needsVideo } from '@/shared/tutors/interview';
import { useI18n } from '@/lib/i18n';
import { tutorPricePerHour } from '@/shared/payments/tutor-price';
import AvailabilityDot from '@/app/components/AvailabilityStatus/AvailabilityStatus';
import {
  isHiddenForAvailability,
  isHiddenForMissingPhoto,
  isHiddenForOnboarding,
  isHiddenFromStudents,
} from '@/shared/availability/listing-visibility';

function useFormatDateTime() {
  const { locale } = useI18n();
  return (value) => {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString(locale === 'en' ? 'en-US' : 'es-ES', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return '—';
    }
  };
}

// ─── Modal genérico para acciones que requieren confirmación ────────────

function ActionModal({ open, title, body, confirmLabel, confirmTone, onConfirm, onClose, requireReason, reasonLabel, busy }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setReason('');
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const tone =
    confirmTone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white'
      : confirmTone === 'success'
        ? 'bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white'
        : 'bg-[var(--calico-orange)] hover:bg-[var(--calico-orange-strong)] disabled:opacity-60 text-[var(--calico-on-orange)]';

  const handleConfirm = async () => {
    if (requireReason && reason.trim().length < 5) {
      setError(t('admin.tutorDetail.modals.common.reasonMin'));
      return;
    }
    await onConfirm(reason.trim());
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
        <div className="flex items-start justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-sm text-gray-600 mb-4">{body}</p>
        {requireReason && (
          <div className="mb-3">
            <label className="block text-xs font-medium text-gray-600 mb-1.5">
              {reasonLabel}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
              placeholder={t('admin.tutorDetail.modals.common.reasonPlaceholder')}
            />
            {error && <p className="text-xs text-rose-600 mt-1">{error}</p>}
          </div>
        )}
        <div className="flex gap-3 mt-4">
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`flex-1 ${tone} py-2.5 rounded-xl text-sm font-semibold transition disabled:cursor-not-allowed`}
          >
            {busy ? t('admin.tutorDetail.modals.common.processing') : confirmLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-semibold transition"
          >
            {t('admin.tutorDetail.modals.common.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Modal para asignar nuevas materias a un tutor aprobado ─────────────

function AssignCoursesModal({ open, onClose, onConfirm, busy, alreadyAssignedIds }) {
  const { t } = useI18n();
  const [allCourses, setAllCourses] = useState([]);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState('');
  const [search, setSearch]         = useState('');
  const [selected, setSelected]     = useState(new Set());

  useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setSearch('');
      setError('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch('/api/courses?includeTest=1')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setAllCourses(Array.isArray(data?.courses) ? data.courses : []);
      })
      .catch(() => { if (!cancelled) setError(t('admin.tutorDetail.modals.assign.loadError')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, t]);

  if (!open) return null;

  const lowerSearch = search.trim().toLowerCase();
  const available = allCourses.filter((c) => {
    if (alreadyAssignedIds.has(c.id)) return false;
    if (!lowerSearch) return true;
    return (
      c.name?.toLowerCase().includes(lowerSearch) ||
      c.code?.toLowerCase().includes(lowerSearch)
    );
  });

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-label={t('admin.tutorDetail.modals.assign.title')} className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl flex flex-col max-h-[80vh]">
        <div className="flex items-start justify-between mb-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-800">{t('admin.tutorDetail.modals.assign.title')}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {t('admin.tutorDetail.modals.assign.subtitle')}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('admin.tutorDetail.modals.assign.search')}
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        <div className="flex-1 overflow-y-auto -mx-2 px-2">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-400">
              {t('admin.tutorDetail.modals.assign.loading')}
            </div>
          ) : error ? (
            <div className="py-4 px-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-700">{error}</div>
          ) : available.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-400">
              {alreadyAssignedIds.size > 0
                ? t('admin.tutorDetail.modals.assign.emptyAvailable')
                : t('admin.tutorDetail.modals.assign.emptyAll')}
            </div>
          ) : (
            <ul className="flex flex-col gap-1">
              {available.map((c) => {
                const checked = selected.has(c.id);
                return (
                  <li key={c.id}>
                    <label className={`flex items-center gap-3 px-3 py-2 rounded-xl border cursor-pointer transition ${
                      checked ? 'border-emerald-300 bg-emerald-50' : 'border-gray-100 hover:bg-gray-50'
                    }`}>
                      <input
                        type="checkbox"
                        className="accent-emerald-600 w-4 h-4"
                        checked={checked}
                        onChange={() => toggle(c.id)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-800 truncate">{c.name}</p>
                        {c.code && <p className="text-[11px] text-gray-500">{c.code}</p>}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 mt-4">
          <span className="text-xs text-gray-500">
            {t(
              selected.size === 1
                ? 'admin.tutorDetail.modals.assign.selected_one'
                : 'admin.tutorDetail.modals.assign.selected_other',
              { count: selected.size },
            )}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="bg-gray-100 hover:bg-gray-200 text-gray-700 py-2 px-4 rounded-xl text-sm font-semibold transition"
            >
              {t('admin.tutorDetail.modals.common.cancel')}
            </button>
            <button
              type="button"
              disabled={busy || selected.size === 0}
              onClick={() => onConfirm(Array.from(selected))}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 disabled:cursor-not-allowed text-white py-2 px-4 rounded-xl text-sm font-semibold transition"
            >
              {busy
                ? t('admin.tutorDetail.modals.assign.submitting')
                : selected.size > 0
                  ? t('admin.tutorDetail.modals.assign.submitWithCount', { count: selected.size })
                  : t('admin.tutorDetail.modals.assign.submit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ──────────────────────────────────────────────────────────

/**
 * The tutor side of a person's ficha (Personas → una persona → "Tutor"): the
 * application to review, the courses they teach, their availability and
 * visibility to students, and suspending or reinstating them. The person's
 * identity card lives in the ficha above it, so this panel has none.
 * `onChanged` fires after every action that changes what that card shows.
 */
/** What the tutor charges per hour in the course, and the recommended price if it differs. */
function CoursePrice({ tutorCourse }) {
  const { t, formatCurrency } = useI18n();
  const recommended = Number(tutorCourse.course.basePrice);
  const price = tutorPricePerHour({ basePrice: recommended, tutorPrice: tutorCourse.pricePerHour });
  if (price === null) return null;
  return (
    <p className="text-[11px] text-[var(--calico-slate-500)]">
      {t(`admin.tutorDetail.coursesSection.${price === recommended ? 'price' : 'ownPrice'}`, {
        price: formatCurrency(price), recommended: formatCurrency(recommended),
      })}
    </p>
  );
}

export default function TutorManagement({ userId, onChanged = null }) {
  const { t } = useI18n();
  const formatDate = useFormatDateTime();

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedCourseIds, setSelectedCourseIds] = useState(new Set());
  const [modal, setModal] = useState(null);     // 'approve' | 'reject' | 'suspend' | 'reinstate' | 'assign'
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');       // success banner
  const [coursesBusy, setCoursesBusy] = useState(null);  // courseId currently mutating

  const loadedOnce = useRef(false);
  const load = useCallback(async () => {
    // Spinner only the first time: a reload after an action keeps the panel
    // (and its success banner) on screen.
    if (!loadedOnce.current) setLoading(true);
    setError('');
    try {
      const res = await AdminService.getTutorDetail(userId);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.loadFailed'));
      setDetail(res);
      if (loadedOnce.current) onChanged?.();
      loadedOnce.current = true;
      // Pre-seleccionar todas las materias de la solicitud (si hay) por default
      const subjectIds = res.latestApplication?.subjects ?? [];
      setSelectedCourseIds(new Set(subjectIds));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, t, onChanged]);

  useEffect(() => { if (userId) load(); }, [userId, load]);

  /** The tab opens with the click: after the request the browser would block it. */
  const openGrades = async () => {
    const tab = window.open('', '_blank');
    setError('');
    const res = await AdminService.getTutorGradesUrl(userId);
    if (res.success && tab) {
      tab.opener = null;
      tab.location = res.url;
      return;
    }
    tab?.close();
    setError(t('admin.tutorDetail.applicationSection.gradesError'));
  };

  const toggleCourse = (id) => {
    setSelectedCourseIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ─── Action handlers ────────────────────────────────────────────────

  const handleApprove = async () => {
    setBusy(true);
    try {
      const res = await AdminService.approveTutor(userId, Array.from(selectedCourseIds));
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.approve'));
      setFlash(t('admin.tutorDetail.flash.approved', { count: res.approvedCourseIds?.length || 0 }));
      setModal(null);
      await load();
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (reason) => {
    setBusy(true);
    try {
      const res = await AdminService.rejectTutor(userId, reason);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.reject'));
      setFlash(t('admin.tutorDetail.flash.rejected'));
      setModal(null);
      await load();
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSuspend = async (reason) => {
    setBusy(true);
    try {
      const res = await AdminService.suspendTutor(userId, reason);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.suspend'));
      const summary = res.user?.sessionCancellation ?? {};
      const cancelled = res.user?.cancelledSessionsCount ?? 0;
      const flash = [
        cancelled > 0
          ? t('admin.tutorDetail.flash.suspendedWithCancellations', { count: cancelled })
          : t('admin.tutorDetail.flash.suspended'),
      ];
      if (summary.refundsPending > 0) {
        flash.push(t('admin.tutorDetail.flash.suspendRefundsPending', { count: summary.refundsPending }));
      }
      // Problems go to the error banner, set after load() (which clears it).
      const problems = [];
      if (summary.incomplete) problems.push(t('admin.tutorDetail.suspendIssues.incomplete'));
      if (summary.skipped > 0) problems.push(t('admin.tutorDetail.suspendIssues.skipped', { count: summary.skipped }));
      if (summary.failed > 0) problems.push(t('admin.tutorDetail.suspendIssues.failed', { count: summary.failed }));
      if (summary.calendarFailed > 0) problems.push(t('admin.tutorDetail.suspendIssues.calendarFailed', { count: summary.calendarFailed }));
      if (summary.emailsFailed > 0) problems.push(t('admin.tutorDetail.suspendIssues.emailsFailed', { count: summary.emailsFailed }));
      setFlash(flash.join(' '));
      setModal(null);
      await load();
      if (problems.length) setError(problems.join(' '));
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleReinstate = async () => {
    setBusy(true);
    try {
      const res = await AdminService.reinstateTutor(userId);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.reinstate'));
      setFlash(t('admin.tutorDetail.flash.reinstated'));
      setModal(null);
      await load();
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  // Recordatorio "pon tu horario" a este tutor (correo + notificación in-app).
  // Solo tiene sentido si hoy no aparece para los estudiantes.
  const handleRemind = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await AdminService.sendAvailabilityReminder(userId);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.remind'));
      setFlash(t('admin.tutorDetail.flash.reminded', { email: res.sent?.[0]?.email ?? detail?.user?.email ?? '' }));
      setModal(null);
      await load();
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignCourses = async (courseIds) => {
    setBusy(true);
    try {
      const res = await AdminService.assignCoursesToTutor(userId, courseIds, 'Approved');
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.assign'));
      setFlash(t('admin.tutorDetail.flash.assigned', { count: res.assignedCourseIds?.length || 0 }));
      setModal(null);
      await load();
    } catch (e) {
      setError(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSetCourseStatus = async (courseId, newStatus) => {
    setCoursesBusy(courseId);
    setError('');
    try {
      const res = await AdminService.setTutorCourseStatus(userId, courseId, newStatus);
      if (!res.success) throw new Error(res.error || t('admin.tutorDetail.errors.courseStatus'));
      setFlash(t('admin.tutorDetail.flash.courseStatus', { status: newStatus }));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setCoursesBusy(null);
    }
  };

  // ─── Render ─────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  const u = detail.user;
  const application = detail.latestApplication;
  const isPendingApplication = application?.status === 'Pending' && !u.isTutorApproved;

  return (
    <div className="flex flex-col gap-5">
      {flash && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm rounded-xl px-4 py-3">
          {flash}
        </div>
      )}
      {error && detail && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {/* ── Availability traffic light (approved tutors only) ──────── */}
      {u.isTutorApproved && detail?.calendarAvailability && (
        <section className="bg-white rounded-2xl border border-gray-100 p-5">
          <h3 className="text-sm font-semibold text-gray-800 mb-3">
            {t('admin.tutors.availability.detailTitle', {
              days: detail.calendarAvailability.windowDays,
            })}
          </h3>
          <div className="flex items-center gap-2 mb-2">
            <AvailabilityDot availability={detail.calendarAvailability} showLabel />
          </div>

          {/* ¿Aparece en las búsquedas de estudiantes? Si no, por qué (horario
              y/o foto) y, si es por el horario, botón para recordárselo por
              correo. */}
          {isHiddenFromStudents(detail.calendarAvailability) ? (
            <div className="mb-3 bg-rose-50 border border-rose-200 rounded-xl p-3">
              {isHiddenForAvailability(detail.calendarAvailability) && (
                <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-rose-800">
                  <EyeOff className="w-4 h-4" />
                  {t('admin.tutors.availability.hiddenNotice', {
                    hours: detail.calendarAvailability.hours,
                    min: detail.calendarAvailability.minListingHours,
                    days: detail.calendarAvailability.windowDays,
                  })}
                </p>
              )}
              {isHiddenForMissingPhoto(detail.calendarAvailability) && (
                <p className="flex items-center gap-1.5 text-sm font-semibold text-rose-800">
                  <ImageOff className="w-4 h-4 flex-shrink-0" />
                  {t(isHiddenForAvailability(detail.calendarAvailability)
                    ? 'admin.tutors.availability.hiddenAlsoNoPhoto'
                    : 'admin.tutors.availability.hiddenNoPhoto')}
                </p>
              )}
              {isHiddenForOnboarding(detail.calendarAvailability) && (
                <p className="text-sm font-semibold text-rose-800">
                  {t('admin.tutors.availability.hiddenOnboarding')}
                </p>
              )}
              {detail.availabilityReminderSentAt && (
                <p className="text-xs text-rose-700/80 mt-1">
                  {t('admin.tutors.availability.remindedAt', { date: formatDate(detail.availabilityReminderSentAt) })}
                </p>
              )}
              {u.isActive && isHiddenForAvailability(detail.calendarAvailability) && (
                <button
                  type="button"
                  onClick={() => setModal('remind')}
                  disabled={busy}
                  className="mt-2 inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold transition disabled:opacity-60"
                >
                  <Mail className="w-3.5 h-3.5" /> {t('admin.tutors.availability.remindButton')}
                </button>
              )}
            </div>
          ) : (
            <p className="mb-2 text-xs font-medium text-emerald-700">
              {t('admin.tutors.availability.listedNotice')}
            </p>
          )}

          {detail.calendarAvailability.hasAnyBlocks && (
            <p className="text-sm text-gray-700">
              {t('admin.tutors.availability.detailHours', {
                hours: detail.calendarAvailability.hours,
              })}
              {' · '}
              <span className="text-gray-500">
                {t('admin.tutors.availability.detailThreshold', {
                  threshold: detail.calendarAvailability.thresholdHours,
                })}
              </span>
            </p>
          )}
          {/* Google Calendar es opcional: se informa, pero no define el estado */}
          <p className="text-xs text-gray-500 mt-1">
            {detail.calendarAvailability.calendarConnected
              ? (detail.calendarAvailability.lastSyncedAt
                  ? t('admin.tutors.availability.detailLastSync', {
                      date: formatDate(detail.calendarAvailability.lastSyncedAt),
                    })
                  : t('admin.tutors.availability.detailNeverSynced'))
              : t('admin.tutors.availability.detailManualOnly')}
          </p>
          {detail.calendarAvailability.staleSync && (
            <p className="text-xs text-amber-700 mt-1">
              {t('admin.tutors.availability.detailStale')}
            </p>
          )}
          {detail.calendarAvailability.lastSyncOk === false && (
            <p className="text-xs text-rose-600 mt-1">
              {t('admin.tutors.availability.detailSyncFailed')}
            </p>
          )}
        </section>
      )}

      {/* ── Application section (if pending) ───────────────────────── */}
      {isPendingApplication && (
        <section className="bg-white rounded-2xl border border-gray-100 p-5">
          <h3 className="text-sm font-semibold text-gray-800 mb-3">
            {t('admin.tutorDetail.applicationSection.title')}
          </h3>

          <div className="mb-4">
            <p className="text-xs text-gray-500 mb-1">{t('admin.tutorDetail.applicationSection.reasons')}</p>
            <p className="text-sm text-gray-700 whitespace-pre-line">
              {application.reasonsToTeach}
            </p>
          </div>

          <div className="mb-4">
            <p className="text-xs text-gray-500 mb-1">{t('admin.tutorDetail.applicationSection.grades')}</p>
            {application.hasGrades ? (
              <Button type="button" variant="secondary" size="sm" onClick={openGrades}>
                <FileText /> {t('admin.tutorDetail.applicationSection.seeGrades')}
              </Button>
            ) : (
              <p className="text-sm text-gray-700">{t('admin.tutorDetail.applicationSection.noGrades')}</p>
            )}
          </div>

          <div className="mb-4">
            <p className="text-xs text-gray-500 mb-1">{t('admin.tutorDetail.applicationSection.monitoring')}</p>
            <p className="text-sm text-gray-700 whitespace-pre-line">
              {application.monitoringExperience || t('admin.tutorDetail.applicationSection.noMonitoring')}
            </p>
          </div>

          <div className="mb-4">
            <p className="text-xs text-gray-500 mb-2">
              {t('admin.tutorDetail.applicationSection.subjectsLabel')}
            </p>
            <div className="flex flex-col gap-2">
              {(application.subjectsResolved || []).map((c) => {
                const checked = selectedCourseIds.has(c.id);
                const asked = detail.tutorCourses.find((tc) => tc.courseId === c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl border cursor-pointer transition ${
                      checked
                        ? 'border-emerald-300 bg-emerald-50'
                        : 'border-gray-200 bg-gray-50 hover:bg-gray-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="accent-emerald-600 w-4 h-4"
                      checked={checked}
                      onChange={() => toggleCourse(c.id)}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800">{c.name}</p>
                      {c.code && <p className="text-[11px] text-gray-500">{c.code}</p>}
                      {asked?.experience && <p className="text-xs text-gray-700 mt-1 whitespace-pre-line">{asked.experience}</p>}
                      {asked?.workSampleUrl ? (
                        <a
                          href={asked.workSampleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--calico-orange-text)] hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" /> {t('admin.tutorDetail.applicationSection.video')}
                        </a>
                      ) : needsVideo(asked?.course) && (
                        <p className="text-xs text-gray-500 mt-1">{t('admin.tutorDetail.applicationSection.noVideo')}</p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
            <p className="text-[11px] text-gray-400 mt-2">
              {t('admin.tutorDetail.applicationSection.subjectsHelp')}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={selectedCourseIds.size === 0}
              onClick={() => setModal('approve')}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl text-sm font-semibold"
            >
              <Check className="w-4 h-4" /> {t('admin.tutorDetail.applicationSection.approveSelected')}
            </button>
            <button
              type="button"
              onClick={() => setModal('reject')}
              className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-xl text-sm font-semibold"
            >
              <X className="w-4 h-4" /> {t('admin.tutorDetail.applicationSection.reject')}
            </button>
          </div>
        </section>
      )}

      {/* ── Materias del tutor (per-course status + assign) ──────── */}
      {u.isTutorApproved && (
        <section className="bg-white rounded-2xl border border-gray-100 p-5">
          <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
            <h3 className="text-sm font-semibold text-gray-800">
              {t('admin.tutorDetail.coursesSection.title')}
            </h3>
            <button
              type="button"
              onClick={() => setModal('assign')}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('admin.tutorDetail.coursesSection.assign')}
            </button>
          </div>

          {detail.tutorCourses.length === 0 ? (
            <p className="text-sm text-gray-500">
              {t('admin.tutorDetail.coursesSection.empty')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {detail.tutorCourses.map((tc) => {
                const isBusy = coursesBusy === tc.courseId;
                return (
                  <li
                    key={`${tc.tutorId}-${tc.courseId}`}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-gray-50 gap-3 flex-wrap"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-800">{tc.course.name}</p>
                      {tc.course.code && (
                        <p className="text-[11px] text-gray-500">{tc.course.code}</p>
                      )}
                      <CoursePrice tutorCourse={tc} />
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span
                        className={`text-[11px] font-medium px-2 py-1 rounded-full ${
                          tc.status === 'Approved'
                            ? 'bg-emerald-100 text-emerald-700'
                            : tc.status === 'Rejected'
                              ? 'bg-rose-100 text-rose-700'
                              : tc.status === 'Paused'
                                ? 'bg-[var(--calico-slate-100)] text-[var(--calico-slate-700)]'
                                : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {tc.status}
                      </span>
                      {/* Inline action: cambiar entre Approved / Rejected sin recargar.
                          Una materia pausada ya está aprobada: reactivarla es decisión del tutor. */}
                      {tc.status !== 'Approved' && tc.status !== 'Paused' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSetCourseStatus(tc.courseId, 'Approved')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-2 py-1 rounded-lg transition"
                          title={t('admin.tutorDetail.coursesSection.approveTitle')}
                        >
                          <Check className="w-3 h-3" />
                          {t('admin.tutorDetail.coursesSection.approve')}
                        </button>
                      )}
                      {tc.status !== 'Rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSetCourseStatus(tc.courseId, 'Rejected')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 px-2 py-1 rounded-lg transition"
                          title={t('admin.tutorDetail.coursesSection.rejectTitle')}
                        >
                          <X className="w-3 h-3" />
                          {t('admin.tutorDetail.coursesSection.reject')}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* ── Moderation actions for approved tutors ────────────────── */}
      {u.isTutorApproved && (
        <section className="bg-white rounded-2xl border border-gray-100 p-5">
          <h3 className="text-sm font-semibold text-gray-800 mb-3">
            {t('admin.tutorDetail.moderationSection.title')}
          </h3>
          {u.isActive ? (
            <button
              type="button"
              onClick={() => setModal('suspend')}
              className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-xl text-sm font-semibold"
            >
              <AlertOctagon className="w-4 h-4" /> {t('admin.tutorDetail.moderationSection.suspend')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setModal('reinstate')}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold"
            >
              <RotateCcw className="w-4 h-4" /> {t('admin.tutorDetail.moderationSection.reinstate')}
            </button>
          )}
        </section>
      )}

      {/* ── Modals ────────────────────────────────────────────────── */}
      <ActionModal
        open={modal === 'approve'}
        title={t('admin.tutorDetail.modals.approve.title')}
        body={t('admin.tutorDetail.modals.approve.body', { count: selectedCourseIds.size })}
        confirmLabel={t('admin.tutorDetail.modals.approve.confirm')}
        confirmTone="success"
        onConfirm={handleApprove}
        onClose={() => setModal(null)}
        busy={busy}
      />
      <ActionModal
        open={modal === 'reject'}
        title={t('admin.tutorDetail.modals.reject.title')}
        body={t('admin.tutorDetail.modals.reject.body')}
        confirmLabel={t('admin.tutorDetail.modals.reject.confirm')}
        confirmTone="danger"
        requireReason
        reasonLabel={t('admin.tutorDetail.modals.reject.reasonLabel')}
        onConfirm={handleReject}
        onClose={() => setModal(null)}
        busy={busy}
      />
      <ActionModal
        open={modal === 'suspend'}
        title={t('admin.tutorDetail.modals.suspend.title')}
        body={t('admin.tutorDetail.modals.suspend.body')}
        confirmLabel={t('admin.tutorDetail.modals.suspend.confirm')}
        confirmTone="danger"
        requireReason
        reasonLabel={t('admin.tutorDetail.modals.suspend.reasonLabel')}
        onConfirm={handleSuspend}
        onClose={() => setModal(null)}
        busy={busy}
      />
      <ActionModal
        open={modal === 'reinstate'}
        title={t('admin.tutorDetail.modals.reinstate.title')}
        body={t('admin.tutorDetail.modals.reinstate.body')}
        confirmLabel={t('admin.tutorDetail.modals.reinstate.confirm')}
        confirmTone="success"
        onConfirm={handleReinstate}
        onClose={() => setModal(null)}
        busy={busy}
      />
      <ActionModal
        open={modal === 'remind'}
        title={t('admin.tutors.availability.reminderModalTitle')}
        body={t('admin.tutors.availability.reminderModalBody', { email: u.email })}
        confirmLabel={t('admin.tutors.availability.reminderModalConfirm')}
        confirmTone="danger"
        onConfirm={handleRemind}
        onClose={() => setModal(null)}
        busy={busy}
      />

      <AssignCoursesModal
        open={modal === 'assign'}
        onClose={() => setModal(null)}
        onConfirm={handleAssignCourses}
        busy={busy}
        alreadyAssignedIds={new Set(detail.tutorCourses.map((tc) => tc.courseId))}
      />
    </div>
  );
}
