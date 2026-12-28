"use client";

import { Edit2, FileText, PauseCircle, PlayCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CourseCard } from "@/components/ui/course-card";
import { useI18n } from "@/lib/i18n";
import { tutorPayout } from "@/shared/payments/fees";
import { tutorPricePerHour, tutorPriceRange } from "@/shared/payments/tutor-price";
import CourseActionsMenu from "./CourseActionsMenu";
import CoursePriceEditor from "./CoursePriceEditor";
import ExperienceEditor from "./ExperienceEditor";

const STATUS_BADGE = { Approved: "confirmed", Pending: "review", Rejected: "canceled", Paused: "paused" };

/** What each state means for the tutor, next to the course. */
const STATUS_INFO = {
  Pending: "tutorCourses.pendingInfo",
  Rejected: "tutorCourses.rejectedInfo",
  Paused: "tutorCourses.pausedInfo",
};

/**
 * One course of the tutor: its state, the price with a pencil to change it, a
 * small button to pause it and a menu with the rest. The page keeps the list
 * and which form is open.
 *
 * @param {{
 *   tutorCourse: object, busy: boolean, errorKey: string|null,
 *   editing: "price"|"experience"|null, onEdit: (field: string|null) => void,
 *   onChange: (changes: object) => void, onTogglePause: () => void, onRemove: () => void,
 * }} props
 */
export default function TutorCourseCard({
  tutorCourse, busy, errorKey, editing, onEdit, onChange, onTogglePause, onRemove,
}) {
  const { t, formatCurrency } = useI18n();
  const { status, experience, workSampleUrl, pricePerHour } = tutorCourse;
  const course = tutorCourse.course ?? {};
  const active = status === "Approved";
  // Approved by Calico: a paused course keeps its approval.
  const isApproved = active || status === "Paused";

  const range = isApproved ? tutorPriceRange(course.basePrice) : null;
  const price = range && tutorPricePerHour({ basePrice: course.basePrice, tutorPrice: pricePerHour });
  const isRecommended = price === range?.recommended;

  const evidence = workSampleUrl && {
    key: "evidence", icon: FileText, label: t("tutorCourses.card.viewEvidence"), href: workSampleUrl,
  };
  const items = isApproved
    ? [{ key: "experience", icon: Edit2, label: t("tutorCourses.card.editExperience"), onSelect: () => onEdit("experience") }, evidence]
    : [evidence, { key: "remove", icon: Trash2, label: t("tutorCourses.card.removeRequest"), danger: true, onSelect: onRemove }];
  const PauseIcon = active ? PauseCircle : PlayCircle;

  return (
    <CourseCard
      mode="manage"
      course={course}
      status={{ key: STATUS_BADGE[status] ?? "review", label: t(`tutorCourses.status.${status.toLowerCase()}`) }}
      price={price ? formatCurrency(price) : undefined}
      recommendedPrice={price && !isRecommended ? formatCurrency(range.recommended) : undefined}
      priceAction={editing !== "price" && (
        <Button
          type="button"
          variant="icon"
          size="sm"
          aria-label={t("tutorCourses.price.editAria", { name: course.name })}
          title={t("tutorCourses.card.editPrice")}
          onClick={() => onEdit("price")}
        >
          <Edit2 className="size-3.5" aria-hidden="true" />
        </Button>
      )}
      action={isApproved && !editing && (
        <Button
          type="button"
          variant="soft"
          size="sm"
          loading={busy}
          aria-label={t(active ? "tutorCourses.card.pauseAria" : "tutorCourses.card.resumeAria", { name: course.name })}
          onClick={onTogglePause}
        >
          <PauseIcon aria-hidden="true" />
          {t(active ? "tutorCourses.card.pause" : "tutorCourses.card.resume")}
        </Button>
      )}
      menu={
        <CourseActionsMenu
          label={t("tutorCourses.card.moreAria", { name: course.name })}
          items={items.filter(Boolean)}
          loading={busy && !isApproved}
        />
      }
    >
      {errorKey && <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t(errorKey)}</p>}

      {STATUS_INFO[status] && (
        <p className="text-xs text-[var(--calico-body-muted)]">{t(STATUS_INFO[status])}</p>
      )}

      {price && editing !== "price" && (
        <p data-testid="course-price" className="text-xs text-[var(--calico-body-muted)]">
          {isRecommended && `${t("tutorCourses.price.isRecommended")} · `}
          {t("tutorCourses.price.youGet", { price: formatCurrency(tutorPayout(price)) })}
        </p>
      )}

      {editing === "price" && (
        <CoursePriceEditor
          tutorCourse={tutorCourse}
          onSaved={(saved) => onChange({ pricePerHour: saved })}
          onClose={() => onEdit(null)}
        />
      )}

      {editing === "experience" ? (
        <ExperienceEditor
          tutorCourse={tutorCourse}
          onSaved={(saved) => onChange({ experience: saved })}
          onClose={() => onEdit(null)}
        />
      ) : isApproved && (
        <p className="line-clamp-2 text-xs text-[var(--calico-ink)]">
          {experience || t("tutorCourses.card.noExperience")}
        </p>
      )}
    </CourseCard>
  );
}
