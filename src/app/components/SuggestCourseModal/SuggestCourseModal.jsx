"use client";

import { useState } from "react";
import { Lightbulb, CheckCircle2, X } from "lucide-react";
import { authFetch } from "../../services/authFetch";
import { useI18n } from "../../../lib/i18n";
import { Button } from '@/components/ui/button';

const emptyForm = { code: "", name: "", notes: "" };

/** Window to suggest a missing course. Render it only while it is open. */
export default function SuggestCourseModal({ onClose }) {
  const { t } = useI18n();
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const update = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");

    const { ok, data } = await authFetch("/api/course-suggestions", {
      method: "POST",
      body: JSON.stringify({
        code: form.code,
        name: form.name,
        notes: form.notes,
      }),
    });

    setSubmitting(false);
    if (ok) {
      setSuccess(true);
      setTimeout(onClose, 1400);
      return;
    }

    setError(
      data?.error === "COURSE_EXISTS"
        ? t("courseSuggestion.errors.exists")
        : data?.error || t("courseSuggestion.errors.generic"),
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="suggest-course-title" className="w-full max-w-md rounded-[var(--radius-lg)] bg-[var(--card)] shadow-[var(--elev-modal)]">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--calico-slate-200)] p-5">
          <div className="flex items-start gap-3">
            <div className="rounded-[var(--radius-md)] bg-[var(--role-soft)] p-2">
              <Lightbulb className="h-5 w-5 text-[var(--role-text)]" />
            </div>
            <div>
              <h2 id="suggest-course-title" className="text-base font-bold text-[var(--calico-ink)]">{t("courseSuggestion.title")}</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--calico-body-muted)]">{t("courseSuggestion.subtitle")}</p>
            </div>
          </div>
          <Button variant="icon" size="sm" aria-label={t('common.close')} type="button" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </div>

        {success ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <CheckCircle2 className="h-12 w-12 text-[var(--calico-green-success-dark)]" />
            <p className="text-sm font-medium text-[var(--calico-ink)]">{t("courseSuggestion.success")}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4 p-5">
            {error && (
              <div className="rounded-[var(--radius-md)] bg-[var(--calico-danger-soft)] px-3 py-2 text-sm text-[var(--calico-danger-strong)]" role="alert">
                {error}
              </div>
            )}

            <label className="text-sm font-medium text-[var(--calico-ink)]">
              {t("courseSuggestion.fields.code")}
              <input
                required
                value={form.code}
                onChange={update("code")}
                className="mt-1 w-full rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] px-3 py-2 text-sm uppercase"
              />
            </label>

            <label className="text-sm font-medium text-[var(--calico-ink)]">
              {t("courseSuggestion.fields.name")}
              <input
                required
                value={form.name}
                onChange={update("name")}
                className="mt-1 w-full rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] px-3 py-2 text-sm"
              />
            </label>

            <label className="text-sm font-medium text-[var(--calico-ink)]">
              {t("courseSuggestion.fields.notes")}
              <textarea
                value={form.notes}
                onChange={update("notes")}
                rows={3}
                className="mt-1 w-full rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" onClick={onClose} variant="secondary">
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={submitting} variant="primary">
                {t("courseSuggestion.submit")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
