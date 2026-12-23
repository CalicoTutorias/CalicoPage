"use client";

import { useId, useState } from "react";
import { Edit2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { TutorCourseService } from "@/app/services/core/TutorCourseService";
import { parseCopPrice } from "@/shared/payments/cop-input";
import { tutorPayout } from "@/shared/payments/fees";
import { isTutorPriceAllowed, tutorPricePerHour, tutorPriceRange } from "@/shared/payments/tutor-price";

const NS = "tutorCourses.price";

/**
 * What the tutor charges per hour in one course (plan F3): the recommended
 * price unless they set their own, within the range the server also enforces.
 *
 * @param {{ tutorCourse: object, onSaved: (pricePerHour: string|number|null) => void }} props
 */
export default function CoursePriceEditor({ tutorCourse, onSaved }) {
  const { t, formatCurrency } = useI18n();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState(null);

  const { course, courseId, pricePerHour } = tutorCourse;
  const range = tutorPriceRange(course?.basePrice);
  if (!range) return null;

  const price = tutorPricePerHour({ basePrice: course.basePrice, tutorPrice: pricePerHour });
  const isRecommended = price === range.recommended;
  const typed = parseCopPrice(value);
  const allowed = isTutorPriceAllowed(typed, course.basePrice);
  const limits = { min: formatCurrency(range.min), max: formatCurrency(range.max) };

  const open = () => {
    setValue(String(price));
    setErrorKey(null);
    setEditing(true);
  };

  const save = async (next) => {
    setSaving(true);
    setErrorKey(null);
    const res = await TutorCourseService.setPrice(courseId, next);
    setSaving(false);
    if (!res.success) {
      // Calico changed the recommended price meanwhile: the range here is old.
      setErrorKey(res.code === "PRICE_OUT_OF_RANGE" ? "rangeChanged" : "saveError");
      return;
    }
    onSaved(res.tutorCourse.pricePerHour);
    setEditing(false);
  };

  const submit = (event) => {
    event.preventDefault();
    if (allowed && !saving) save(typed);
  };

  return (
    <div className="rounded-lg bg-[var(--calico-slate-100)] px-3 py-2 mb-3" data-testid="course-price">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--calico-slate-700)]">{t(`${NS}.label`)}</span>
        <span className="flex items-center gap-1">
          <span className="text-sm font-semibold tabular-nums text-[var(--calico-ink)]">
            {t(`${NS}.perHour`, { price: formatCurrency(price) })}
          </span>
          {!editing && (
            <Button type="button" variant="ghost" size="sm" aria-label={t(`${NS}.editAria`, { name: course.name })} onClick={open}>
              <Edit2 aria-hidden="true" />
              {t(`${NS}.edit`)}
            </Button>
          )}
        </span>
      </div>

      {!editing && (
        <p className="text-xs text-[var(--calico-slate-500)]">
          {isRecommended
            ? t(`${NS}.isRecommended`)
            : t(`${NS}.recommended`, { price: formatCurrency(range.recommended) })}
          {" · "}
          {t(`${NS}.youGet`, { price: formatCurrency(tutorPayout(price)) })}
        </p>
      )}

      {editing && (
        <form onSubmit={submit} className="mt-2 flex flex-col gap-2">
          <label htmlFor={id} className="sr-only">{t(`${NS}.inputLabel`, { name: course.name })}</label>
          <input
            id={id}
            type="text"
            inputMode="numeric"
            autoFocus
            value={value}
            disabled={saving}
            aria-invalid={!allowed}
            aria-describedby={`${id}-help`}
            onChange={(e) => setValue(e.target.value)}
            className="h-10 w-full rounded-md border border-[var(--calico-slate-300)] bg-white px-3 text-sm tabular-nums"
          />
          <p
            id={`${id}-help`}
            className={`text-xs ${allowed ? "text-[var(--calico-slate-500)]" : "text-[var(--calico-danger-strong)]"}`}
          >
            {t(`${NS}.range`, limits)}
            {allowed && ` ${t(`${NS}.youGet`, { price: formatCurrency(tutorPayout(typed)) })}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="tutor" size="sm" disabled={!allowed || saving}>
              {t(`${NS}.${saving ? "saving" : "save"}`)}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setEditing(false)}>
              {t(`${NS}.cancel`)}
            </Button>
            {!isRecommended && (
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => save(null)}>
                {t(`${NS}.useRecommended`, { price: formatCurrency(range.recommended) })}
              </Button>
            )}
          </div>
          {errorKey && <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t(`${NS}.${errorKey}`)}</p>}
        </form>
      )}
    </div>
  );
}
