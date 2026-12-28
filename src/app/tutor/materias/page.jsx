"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "../../../components/ui/button";
import { useAuth } from "@/app/context/SecureAuthContext";
import { authFetch } from "@/app/services/authFetch";
import { TutorCourseService } from "@/app/services/core/TutorCourseService";
import { CALICO_COMMISSION_PCT } from "@/shared/payments/fees";
import SuggestCourseLine from "../../components/SuggestCourseModal/SuggestCourseLine";
import YarnLoader from "../../components/BrandMotion/YarnLoader";
import RequestCoursesModal from "./_components/RequestCoursesModal";
import TutorCourseCard from "./_components/TutorCourseCard";
import routes from "@/routes";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filters";
import { MetricCard } from "@/components/ui/metric-card";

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

  // The card being paused, resumed or removed, and what went wrong in one.
  const [busyId, setBusyId] = useState(null);
  const [cardError, setCardError] = useState(null); // { courseId, key }

  // The form open in a card, one at a time.
  const [editing, setEditing] = useState(null); // { courseId, field: "price" | "experience" }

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
    setBusyId(courseId);
    setCardError(null);
    const { ok } = await authFetch(`/api/tutor/courses/${courseId}`, { method: "DELETE" });
    if (ok) await fetchData();
    else setCardError({ courseId, key: "tutorCourses.card.removeError" });
    setBusyId(null);
  }

  async function togglePause(tc) {
    const pausing = tc.status === "Approved";
    setBusyId(tc.courseId);
    setCardError(null);
    const res = pausing
      ? await TutorCourseService.pause(tc.courseId)
      : await TutorCourseService.resume(tc.courseId);
    setBusyId(null);

    if (!res.success) {
      setCardError({ courseId: tc.courseId, key: pausing ? "tutorCourses.card.pauseError" : "tutorCourses.card.resumeError" });
      return;
    }
    setTutorCourses((prev) =>
      prev.map((item) => (item.courseId === tc.courseId ? { ...item, status: res.tutorCourse.status } : item)),
    );
  }

  function updateCourse(courseId, changes) {
    setTutorCourses((prev) => prev.map((tc) => (tc.courseId === courseId ? { ...tc, ...changes } : tc)));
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
          <Button type="button" variant="primary" onClick={openModal} disabled={availableCourses.length === 0}>
            {t("tutorCourses.request.button")}
          </Button>
        }
      >
        <SuggestCourseLine />
      </PageHeader>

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

      {/* Said once here, not in every card */}
      {approved.length + paused.length > 0 && (
        <p className="mb-4 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
          {t("tutorCourses.commissionNote", { commission: CALICO_COMMISSION_PCT })}
        </p>
      )}

      {/* Course grid */}
      {loading ? (
        <YarnLoader tone="tutor" label={t("tutorCourses.loading")} className="py-12" />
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
          {filteredCourses.map((tc) => (
            <TutorCourseCard
              key={tc.courseId}
              tutorCourse={tc}
              busy={busyId === tc.courseId}
              errorKey={cardError?.courseId === tc.courseId ? cardError.key : null}
              editing={editing?.courseId === tc.courseId ? editing.field : null}
              onEdit={(field) => setEditing(field && { courseId: tc.courseId, field })}
              onChange={(changes) => updateCourse(tc.courseId, changes)}
              onTogglePause={() => togglePause(tc)}
              onRemove={() => handleRemove(tc.courseId)}
            />
          ))}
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
    </div>
  );
}
