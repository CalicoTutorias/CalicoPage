"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { Edit2, Lightbulb, PauseCircle, PlayCircle, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "../../../components/ui/button";
import { useAuth } from "@/app/context/SecureAuthContext";
import { authFetch } from "@/app/services/authFetch";
import { TutorCourseService } from "@/app/services/core/TutorCourseService";
import { CALICO_COMMISSION_PCT } from "@/shared/payments/fees";
import SuggestCourseModal from "../../components/SuggestCourseModal/SuggestCourseModal";
import RequestCoursesModal from "./_components/RequestCoursesModal";
import CoursePriceEditor from "./_components/CoursePriceEditor";
import routes from "@/routes";
import { CourseCard } from "@/components/ui/course-card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filters";
import { MetricCard } from "@/components/ui/metric-card";
import { tutorPricePerHour, tutorPriceRange } from "@/shared/payments/tutor-price";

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

const STATUS_BADGE = { Approved: "confirmed", Pending: "review", Rejected: "canceled", Paused: "paused" };

/** What each state means for the tutor, next to the course. */
const STATUS_INFO = {
  Pending: "tutorCourses.pendingInfo",
  Rejected: "tutorCourses.rejectedInfo",
  Paused: "tutorCourses.pausedInfo",
};

// ─── component ────────────────────────────────────────────────────────────────

export default function TutorMaterias() {
  const { t, formatCurrency } = useI18n();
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

  /** Their price, and Calico's when they charge another one. */
  function priceLabels({ course, pricePerHour }) {
    const range = tutorPriceRange(course?.basePrice);
    if (!range) return {};
    const price = tutorPricePerHour({ basePrice: course.basePrice, tutorPrice: pricePerHour });
    return {
      price: formatCurrency(price),
      recommendedPrice: price === range.recommended ? undefined : formatCurrency(range.recommended),
    };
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
      <PageHeader
        title={t("tutorCourses.title")}
        subtitle={t("tutorCourses.subtitle")}
        action={
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col items-start gap-1.5 md:items-end">
              <p className="text-xs text-[var(--calico-body-muted)]">{t("courseSuggestion.hint")}</p>
              <Button type="button" variant="secondary" onClick={() => setShowSuggestCourse(true)}>
                <Lightbulb size={16} aria-hidden="true" />
                {t("courseSuggestion.open")}
              </Button>
            </div>
            <Button
              type="button"
              variant="primary"
              onClick={openModal}
              disabled={availableCourses.length === 0}
            >
              {t("tutorCourses.request.button")}
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-4">
        <MetricCard label={t("tutorCourses.stats.approvedCourses")} value={approved.length} loading={loading} />
        <MetricCard label={t("tutorCourses.stats.pendingCourses")} value={pending.length} loading={loading} />
        <MetricCard label={t("tutorCourses.stats.availableCourses")} value={availableCourses.length} loading={loading} />
      </div>

      <FilterTabs
        className="mb-5"
        label={t("tutorCourses.title")}
        value={activeTab}
        onChange={setActiveTab}
        options={tabs.map(({ key, label, count }) => ({ value: key, label, count: count || undefined }))}
      />

      {/* Course grid */}
      {loading ? (
        <div className="flex justify-center items-center py-20 text-gray-400 text-sm">
          {t("tutorCourses.loading")}
        </div>
      ) : filteredCourses.length === 0 ? (
        <EmptyState
          scene="emptyCourses"
          title={emptyLabel()}
          action={availableCourses.length > 0 && (activeTab === "approved" || activeTab === "all") && (
            <Button onClick={openModal}>{t("tutorCourses.request.button")}</Button>
          )}
        />
      ) : (
        <div className="grid grid-cols-1 items-start md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCourses.map((tc) => {
            const isEditing = editingCourseId === tc.courseId;
            // Approved by Calico: a paused course keeps its approval.
            const isApproved = tc.status === "Approved" || tc.status === "Paused";

            return (
              <CourseCard
                key={tc.courseId}
                mode="manage"
                course={tc.course ?? {}}
                status={{
                  key: STATUS_BADGE[tc.status] ?? "review",
                  label: t(`tutorCourses.status.${tc.status.toLowerCase()}`),
                }}
                {...(isApproved && priceLabels(tc))}
                action={isApproved && (
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    loading={pausingId === tc.courseId}
                    aria-label={t(tc.status === "Approved" ? "tutorCourses.card.pauseAria" : "tutorCourses.card.resumeAria", { name: tc.course?.name })}
                    onClick={() => togglePause(tc)}
                  >
                    {tc.status === "Approved" ? <PauseCircle aria-hidden="true" /> : <PlayCircle aria-hidden="true" />}
                    {t(tc.status === "Approved" ? "tutorCourses.card.pause" : "tutorCourses.card.resume")}
                  </Button>
                )}
                menu={!isApproved && (
                  <Button
                    variant="icon"
                    size="sm"
                    aria-label={`${t("tutorCourses.card.remove")}: ${tc.course?.name}`}
                    title={t("tutorCourses.card.remove")}
                    loading={removingId === tc.courseId}
                    onClick={() => handleRemove(tc.courseId)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                )}
              >
                {pauseError?.courseId === tc.courseId && (
                  <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t(pauseError.key)}</p>
                )}

                {STATUS_INFO[tc.status] && (
                  <p className="text-xs text-[var(--calico-body-muted)]">{t(STATUS_INFO[tc.status])}</p>
                )}

                {/* What the tutor charges per hour (approved only) */}
                {isApproved && <CoursePriceEditor tutorCourse={tc} onSaved={(price) => updatePrice(tc.courseId, price)} />}

                <p className="flex items-center justify-between gap-2 text-xs text-[var(--calico-body-muted)]">
                  {t("tutorCourses.card.commissionLabel")}
                  <span className="font-semibold text-[var(--calico-ink)]">{CALICO_COMMISSION_PCT}</span>
                </p>

                {/* Experience section */}
                {isApproved && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-medium text-gray-600">
                        {t("tutorCourses.card.experience")}
                      </label>
                      {!isEditing && (
                        <Button
                          variant="text"
                          size="sm"
                          aria-label={t("tutorCourses.card.editExperienceAria", { name: tc.course?.name })}
                          onClick={() => startEditExperience(tc.courseId, tc.experience)}
                        >
                          <Edit2 aria-hidden="true" />
                          {t("tutorCourses.card.edit")}
                        </Button>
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
                          <Button size="sm" onClick={() => saveExperience(tc.courseId)} loading={savingCourseId === tc.courseId}>
                            {t("tutorCourses.card.save")}
                          </Button>
                          <Button size="sm" variant="secondary" onClick={cancelEditExperience}>
                            {t("tutorCourses.card.cancel")}
                          </Button>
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
                    className="text-xs text-[var(--role-text)] underline truncate block"
                  >
                    {t("tutorCourses.card.viewEvidence")}
                  </a>
                )}

              </CourseCard>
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
