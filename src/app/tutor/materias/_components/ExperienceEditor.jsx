"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { authFetch } from "@/app/services/authFetch";

const NS = "tutorCourses.card";

/**
 * Form for the tutor's experience with one course, which students read.
 *
 * @param {{ tutorCourse: object, onSaved: (experience: string) => void, onClose: () => void }} props
 */
export default function ExperienceEditor({ tutorCourse, onSaved, onClose }) {
  const { t } = useI18n();
  const id = useId();
  const [value, setValue] = useState(tutorCourse.experience || "");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFailed(false);
    const { ok } = await authFetch(`/api/tutor/courses/${tutorCourse.courseId}`, {
      method: "PATCH",
      body: JSON.stringify({ experience: value }),
    });
    setSaving(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    onSaved(value);
    onClose();
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-xs font-semibold text-[var(--calico-body-muted)]">{t(`${NS}.experience`)}</label>
      <textarea
        id={id}
        rows={4}
        autoFocus
        value={value}
        disabled={saving}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t(`${NS}.experiencePlaceholder`)}
        className="w-full resize-none rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] bg-[var(--card)] p-2 text-sm"
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving}>{t(`${NS}.save`)}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={onClose}>{t(`${NS}.cancel`)}</Button>
      </div>
      {failed && <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t(`${NS}.saveError`)}</p>}
    </form>
  );
}
