"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { Clock, CheckCircle, XCircle, Info, Edit2, Save, Lightbulb, PauseCircle, PlayCircle } from "lucide-react";
import PageSectionHeader from "../../components/PageSectionHeader/PageSectionHeader";
import { Button } from "../../../components/ui/button";
import { useAuth } from "@/app/context/SecureAuthContext";
import { authFetch } from "@/app/services/authFetch";
import { TutorCourseService } from "@/app/services/core/TutorCourseService";
import { CALICO_COMMISSION_PCT } from "@/shared/payments/fees";
import SuggestCourseModal from "../../components/SuggestCourseModal/SuggestCourseModal";
import RequestCoursesModal from "./_components/RequestCoursesModal";
import CoursePriceEditor from "./_components/CoursePriceEditor";
import routes from "@/routes";
import { courseDetail } from "@/shared/courses/course-detail";

// ─── helpers ──────────────────────────────────────────────────────────────────

/**
 * Lee y quita de la URL el ?pedir=<courseId> del aviso "pide esta materia"
 * (plan F9.2). Devuelve el id o null.
 */
function takeRequestParam() {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const courseId = url.searchParams.get(routes.TUTOR_COURSES_REQUEST_PARAM);
  if (!courseId) return null;
  url.searchParams.delete(routes.TUTOR_COURSES_REQUEST_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  return courseId;
}

const STATUS_CONFIG = {
  Approved: {
    color: "bg-emerald-100 text-emerald-800",
    icon: CheckCircle,
    cardBorder: "border-emerald-100",
  },
  Pending: {
    color: "bg-amber-100 text-amber-800",
    icon: Clock,
    cardBorder: "border-amber-100",
  },
  Rejected: {
    color: "bg-red-100 text-red-800",
    icon: XCircle,
    cardBorder: "border-red-100",
  },
  Paused: {
    color: "bg-[var(--calico-slate-100)] text-[var(--calico-slate-700)]",
    icon: PauseCircle,
    cardBorder: "border-[var(--calico-slate-200)]",
  },
};

// ─── component ────────────────────────────────────────────────────────────────

export default function TutorMaterias() {
  const { t } = useI18n();
  const { user } = useAuth();
  const isAdmin = Boolean(user?.isAdmin);

  const [tutorCourses, setTutorCourses] = useState([]);
  const [allCourses, setAllCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");

  // request modal (catálogo + detalles: ./_components/RequestCoursesModal)
  const [showModal, setShowModal] = useState(false);
  // Materia que viene en ?pedir= (aviso "pide esta materia", plan F9.2).
  const [requestCourseId, setRequestCourseId] = useState(null);
  const deepLinkHandled = useRef(false);
  const [showSuggestCourse, setShowSuggestCourse] = useState(false);

  // remove
  const [removingId, setRemovingId] = useState(null);

  // pause / resume
  const [pausingId, setPausingId] = useState(null);
  const [pauseError, setPauseError] = useState(null); // { courseId, key }

  // edit experience
  const [editingCourseId, setEditingCourseId] = useState(null);
  const [editingExperience, setEditingExperience] = useState("");
  const [savingCourseId, setSavingCourseId] = useState(null);

  // ── data ─────────────────────────────────────────────────────────────────────

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [tutorRes, allRes] = await Promise.all([
        authFetch("/api/tutor/courses"),
        authFetch(isAdmin ? "/api/courses?includeTest=1" : "/api/courses"),
      ]);
      
      if (tutorRes.data?.success) {
        setTutorCourses(tutorRes.data.courses ?? []);
      }
      
      if (allRes.data?.success) {
        setAllCourses(allRes.data.courses ?? []);
      }

      // ?pedir=<courseId>, solo en la primera carga: abre la ventana de pedir
      // con esa materia marcada si el tutor todavía no la tiene. Se lee de
      // window.location (no useSearchParams) para no exigir un <Suspense> en
      // la página, y se quita de la URL para que recargar no la vuelva a abrir.
      if (!deepLinkHandled.current) {
        deepLinkHandled.current = true;
        const courseId = takeRequestParam();
        const linked = (tutorRes.data?.courses ?? []).some((tc) => tc.courseId === courseId);
        const exists = (allRes.data?.courses ?? []).some((c) => c.id === courseId);
        if (courseId && !linked && exists) {
          setRequestCourseId(courseId);
          setShowModal(true);
        }
      }
    } catch (error) {
      console.error("[Materias] Fetch error:", error);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ── derived ───────────────────────────────────────────────────────────────────

  const approved = tutorCourses.filter((tc) => tc.status === "Approved");
  const pending = tutorCourses.filter((tc) => tc.status === "Pending");
  const rejected = tutorCourses.filter((tc) => tc.status === "Rejected");
  const paused = tutorCourses.filter((tc) => tc.status === "Paused");

  const linkedIds = new Set(tutorCourses.map((tc) => tc.courseId));
  const availableCourses = allCourses.filter((c) => !linkedIds.has(c.id));

  const filteredCourses =
    activeTab === "approved" ? approved
    : activeTab === "pending" ? pending
    : activeTab === "rejected" ? rejected
    : activeTab === "paused" ? paused
    : tutorCourses;

  const tabs = [
    { key: "all", label: t("tutorCourses.tabs.all"), count: tutorCourses.length },
    { key: "approved", label: t("tutorCourses.tabs.approved"), count: approved.length },
    { key: "pending", label: t("tutorCourses.tabs.pending"), count: pending.length },
    // Stays while it is the open tab: resuming the last one must not leave no tab selected.
    ...(paused.length > 0 || activeTab === "paused"
      ? [{ key: "paused", label: t("tutorCourses.tabs.paused"), count: paused.length }]
      : []),
    ...(rejected.length > 0
      ? [{ key: "rejected", label: t("tutorCourses.tabs.rejected"), count: rejected.length }]
      : []),
  ];

  // ── modal ─────────────────────────────────────────────────────────────────────

  function openModal() {
    setRequestCourseId(null);
    setShowModal(true);
  }

  async function handleRemove(courseId) {
    setRemovingId(courseId);
    await authFetch(`/api/tutor/courses/${courseId}`, { method: "DELETE" });
    await fetchData();
    setRemovingId(null);
  }

  async function togglePause(tc) {
    const pausing = tc.status === "Approved";
    setPausingId(tc.courseId);
    setPauseError(null);
    const res = pausing
      ? await TutorCourseService.pause(tc.courseId)
      : await TutorCourseService.resume(tc.courseId);
    setPausingId(null);

    if (!res.success) {
      setPauseError({ courseId: tc.courseId, key: pausing ? "tutorCourses.card.pauseError" : "tutorCourses.card.resumeError" });
      return;
    }
    setTutorCourses((prev) =>
      prev.map((item) => (item.courseId === tc.courseId ? { ...item, status: res.tutorCourse.status } : item)),
    );
  }

  function updatePrice(courseId, pricePerHour) {
    setTutorCourses((prev) => prev.map((tc) => (tc.courseId === courseId ? { ...tc, pricePerHour } : tc)));
  }

  // Edit experience
  function startEditExperience(courseId, currentExperience) {
    setEditingCourseId(courseId);
    setEditingExperience(currentExperience || "");
  }

  async function saveExperience(courseId) {
    setSavingCourseId(courseId);
    try {
      const { ok, data } = await authFetch(`/api/tutor/courses/${courseId}`, {
        method: "PATCH",
        body: JSON.stringify({ experience: editingExperience }),
      });

      if (ok) {
        // Update the tutorCourses array with the new experience
        setTutorCourses((prev) =>
          prev.map((tc) =>
            tc.courseId === courseId ? { ...tc, experience: editingExperience } : tc,
          ),
        );
        setEditingCourseId(null);
      } else {
        alert(data?.error || t("tutorCourses.card.saveError"));
      }
    } catch (error) {
      console.error("Error saving experience:", error);
      alert(t("tutorCourses.card.saveError"));
    } finally {
      setSavingCourseId(null);
    }
  }

  function cancelEditExperience() {
    setEditingCourseId(null);
    setEditingExperience("");
  }

  function emptyLabel() {
    if (activeTab === "all") return t("tutorCourses.noCourses");
    if (activeTab === "approved") return t("tutorCourses.noApproved");
    if (activeTab === "pending") return t("tutorCourses.noPending");
    if (activeTab === "rejected") return t("tutorCourses.noRejected");
    if (activeTab === "paused") return t("tutorCourses.noPaused");
    return t("tutorCourses.noCourses");
  }

  // ── render ────────────────────────────────────────────────────────────────────

  return (
    <div className="page-container">
      <PageSectionHeader
        title={t("tutorCourses.title")}
        subtitle={t("tutorCourses.subtitle")}
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col items-start gap-1.5 md:items-end">
              <p className="text-xs text-[var(--calico-body-muted)]">{t("courseSuggestion.hint")}</p>
              <Button
                type="button"
                variant="outline"
                className="border-[var(--calico-blue-tutor)] text-[var(--calico-blue-tutor)] hover:bg-[var(--calico-blue-tutor)] hover:text-white"
                onClick={() => setShowSuggestCourse(true)}
              >
                <Lightbulb size={16} aria-hidden="true" />
                {t("courseSuggestion.open")}
              </Button>
            </div>
            <Button
              type="button"
              variant="tutor"
              onClick={openModal}
              disabled={availableCourses.length === 0}
            >
              {t("tutorCourses.request.button")}
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4 mb-6">
        <div className="bg-white rounded-xl p-4 shadow-sm text-center border border-emerald-100">
          <p className="text-2xl font-bold text-emerald-600">{approved.length}</p>
          <p className="text-xs text-gray-500 mt-1">{t("tutorCourses.stats.approvedCourses")}</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm text-center border border-amber-100">
          <p className="text-2xl font-bold text-amber-500">{pending.length}</p>
          <p className="text-xs text-gray-500 mt-1">{t("tutorCourses.stats.pendingCourses")}</p>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm text-center border border-sky-100">
          <p className="text-2xl font-bold text-[var(--calico-blue-tutor)]">{availableCourses.length}</p>
          <p className="text-xs text-gray-500 mt-1">{t("tutorCourses.stats.availableCourses")}</p>
        </div>
      </div>

      {/* Tab filter */}
      <div className="flex gap-2 mb-5 flex-wrap">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? "bg-[var(--calico-blue-tutor)] text-white"
                : "bg-white text-gray-600 border border-gray-200 hover:border-blue-300"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <span className={`ml-1.5 text-xs rounded-full px-1.5 ${
                activeTab === tab.key ? "bg-white/20" : "bg-gray-100"
              }`}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Course grid */}
      {loading ? (
        <div className="flex justify-center items-center py-20 text-gray-400 text-sm">
          {t("tutorCourses.loading")}
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <p className="text-base">{emptyLabel()}</p>
          {activeTab === "approved" && availableCourses.length > 0 && (
            <button onClick={openModal} className="mt-3 text-[var(--calico-blue-tutor)] underline text-sm">
              {t("tutorCourses.request.button")}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filteredCourses.map((tc) => {
            const cfg = STATUS_CONFIG[tc.status] ?? STATUS_CONFIG.Pending;
            const StatusIcon = cfg.icon;
            const isEditing = editingCourseId === tc.courseId;
            // Approved by Calico: a paused course keeps its approval.
            const isApproved = tc.status === "Approved" || tc.status === "Paused";

            return (
              <div
                key={tc.courseId}
                className={`bg-white rounded-xl shadow-sm hover:shadow-md transition-all duration-200 p-5 border ${cfg.cardBorder}`}
              >
                {/* Course header */}
                <div className="flex justify-between items-start gap-2 mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-semibold text-gray-800 leading-snug break-words">
                      {tc.course?.name}
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5">{courseDetail(tc.course)}</p>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium flex-shrink-0 ${cfg.color}`}>
                    <StatusIcon className="w-3 h-3" />
                    {t(`tutorCourses.status.${tc.status.toLowerCase()}`)}
                  </span>
                </div>

                {/* What the tutor charges per hour (approved only) */}
                {isApproved && <CoursePriceEditor tutorCourse={tc} onSaved={(price) => updatePrice(tc.courseId, price)} />}

                {/* Comisión Calico - all statuses */}
                <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2 mb-3">
                  <span className="text-xs text-gray-500">{t("tutorCourses.card.commissionLabel")}</span>
                  <span className="text-sm font-semibold text-gray-800">{CALICO_COMMISSION_PCT}</span>
                </div>

                {/* Status info banners */}
                {tc.status === "Pending" && (
                  <div className="flex items-start gap-1.5 bg-amber-50 rounded-lg px-3 py-2 mb-3">
                    <Info className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-700">{t("tutorCourses.pendingInfo")}</p>
                  </div>
                )}
                {tc.status === "Rejected" && (
                  <div className="flex items-start gap-1.5 bg-red-50 rounded-lg px-3 py-2 mb-3">
                    <Info className="w-3.5 h-3.5 text-red-400 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-red-600">{t("tutorCourses.rejectedInfo")}</p>
                  </div>
                )}
                {tc.status === "Paused" && (
                  <div className="flex items-start gap-1.5 bg-[var(--calico-slate-100)] rounded-lg px-3 py-2 mb-3">
                    <Info className="w-3.5 h-3.5 text-[var(--calico-slate-700)] flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-[var(--calico-slate-700)]">{t("tutorCourses.pausedInfo")}</p>
                  </div>
                )}

                {/* Experience section */}
                {isApproved && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-medium text-gray-600">
                        {t("tutorCourses.card.experience")}
                      </label>
                      {!isEditing && (
                        <button
                          onClick={() => startEditExperience(tc.courseId, tc.experience)}
                          className="text-xs text-[var(--calico-blue-tutor)] hover:text-[var(--calico-blue-tutor-dark)] flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3" />
                          {t("tutorCourses.card.edit")}
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="flex flex-col gap-2">
                        <textarea
                          value={editingExperience}
                          onChange={(e) => setEditingExperience(e.target.value)}
                          placeholder={t("tutorCourses.card.experiencePlaceholder")}
                          className="w-full border border-blue-300 rounded-lg p-2 text-xs resize-none focus:outline-none focus:ring-1 focus:ring-blue-400 bg-white"
                          rows="3"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => saveExperience(tc.courseId)}
                            disabled={savingCourseId === tc.courseId}
                            className="flex-1 flex items-center justify-center gap-1 bg-[var(--calico-blue-tutor)] hover:bg-[var(--calico-blue-tutor-dark)] text-white text-xs py-1.5 rounded-lg font-medium transition-colors disabled:opacity-60"
                          >
                            {savingCourseId === tc.courseId ? (
                              <>
                                <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                                </svg>
                                {t("tutorCourses.card.saving")}
                              </>
                            ) : (
                              <>
                                <Save className="w-3 h-3" />
                                {t("tutorCourses.card.save")}
                              </>
                            )}
                          </button>
                          <button
                            onClick={cancelEditExperience}
                            className="px-3 py-1.5 border border-gray-200 text-gray-600 text-xs rounded-lg hover:bg-gray-50 transition-colors"
                          >
                            {t("tutorCourses.card.cancel")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-gray-600 line-clamp-3">
                        {tc.experience || t("tutorCourses.card.noExperience")}
                      </p>
                    )}
                  </div>
                )}

                {/* Evidence link */}
                {tc.workSampleUrl && (
                  <a
                    href={tc.workSampleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[var(--calico-blue-tutor)] underline truncate block mb-3"
                  >
                    {t("tutorCourses.card.viewEvidence")}
                  </a>
                )}

                {/* Pause / resume (approved only) */}
                {isApproved && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    disabled={pausingId === tc.courseId}
                    aria-label={t(tc.status === "Approved" ? "tutorCourses.card.pauseAria" : "tutorCourses.card.resumeAria", { name: tc.course?.name })}
                    onClick={() => togglePause(tc)}
                  >
                    {tc.status === "Approved" ? <PauseCircle aria-hidden="true" /> : <PlayCircle aria-hidden="true" />}
                    {t(tc.status === "Approved" ? "tutorCourses.card.pause" : "tutorCourses.card.resume")}
                  </Button>
                )}
                {pauseError?.courseId === tc.courseId && (
                  <p role="alert" className="text-xs text-[var(--calico-danger-strong)] mt-2">{t(pauseError.key)}</p>
                )}

                {/* Remove button (only pending/rejected) */}
                {!isApproved && (
                  <button
                    onClick={() => handleRemove(tc.courseId)}
                    disabled={removingId === tc.courseId}
                    className="w-full text-xs text-gray-300 hover:text-red-400 transition-colors py-1 disabled:opacity-50"
                  >
                    {removingId === tc.courseId ? "…" : t("tutorCourses.card.remove")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Request Modal */}
      {showModal && (
        <RequestCoursesModal
          availableCourses={availableCourses}
          initialCourseId={requestCourseId}
          onClose={() => { setShowModal(false); setRequestCourseId(null); }}
          onSubmitted={fetchData}
        />
      )}
      <SuggestCourseModal
        open={showSuggestCourse}
        onClose={() => setShowSuggestCourse(false)}
      />
    </div>
  );
}
