"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { TutorCourseService } from "@/app/services/core/TutorCourseService";
import { parseCopPrice } from "@/shared/payments/cop-input";
import { tutorPayout } from "@/shared/payments/fees";
import { isTutorPriceAllowed, tutorPricePerHour, tutorPriceRange } from "@/shared/payments/tutor-price";

const NS = "tutorCourses.price";

/**
 * Form for what the tutor charges per hour in one course (plan F3): the
 * recommended price unless they set their own, within the range the server also
 * enforces. Only for a course with a recommended price.
 *
 * @param {{ tutorCourse: object, onSaved: (pricePerHour: string|number|null) => void, onClose: () => void }} props
 */
export default function CoursePriceEditor({ tutorCourse, onSaved, onClose }) {
  const { t, formatCurrency } = useI18n();
  const id = useId();
  const { course, courseId, pricePerHour } = tutorCourse;
  const range = tutorPriceRange(course.basePrice);
  const price = tutorPricePerHour({ basePrice: course.basePrice, tutorPrice: pricePerHour });

  const [value, setValue] = useState(String(price));
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState(null);

  const typed = parseCopPrice(value);
  const allowed = isTutorPriceAllowed(typed, course.basePrice);
  const limits = { min: formatCurrency(range.min), max: formatCurrency(range.max) };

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
    onClose();
  };

  const submit = (event) => {
    event.preventDefault();
    if (allowed && !saving) save(typed);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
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
        className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] bg-[var(--card)] px-3 text-sm tabular-nums"
      />
      <p
        id={`${id}-help`}
        className={`text-xs ${allowed ? "text-[var(--calico-slate-500)]" : "text-[var(--calico-danger-strong)]"}`}
      >
        {t(`${NS}.range`, limits)}
        {allowed && ` ${t(`${NS}.youGet`, { price: formatCurrency(tutorPayout(typed)) })}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!allowed || saving}>
          {t(`${NS}.${saving ? "saving" : "save"}`)}
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={onClose}>
          {t(`${NS}.cancel`)}
        </Button>
        {price !== range.recommended && (
          <Button type="button" variant="text" size="sm" disabled={saving} onClick={() => save(null)}>
            {t(`${NS}.useRecommended`, { price: formatCurrency(range.recommended) })}
          </Button>
        )}
      </div>
      {errorKey && <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t(`${NS}.${errorKey}`)}</p>}
    </form>
  );
}
