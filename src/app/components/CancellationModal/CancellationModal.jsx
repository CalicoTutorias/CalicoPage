"use client";

import React, { useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CANCELLATION_RULES, cancellationRuleFor, needsRefundMethod, refundPercentOf, returnsHours, sessionRefund,
} from "@/shared/sessions/cancellation";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { useI18n } from "../../../lib/i18n";

const NS = "sessionDetails.cancellationModal";
const METHODS = [
  { value: "llave", key: "llave", withDetails: true },
  { value: "nequi", key: "nequi", withDetails: true },
  { value: "use_future_session", key: "useFutureSession", withDetails: false },
];
const FIELD = "w-full px-4 py-2 border border-[var(--calico-slate-300)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--calico-danger)]";
const LABEL = "block text-sm font-semibold text-[var(--calico-ink)] mb-2";
const NOTE = "text-xs text-[var(--calico-body-muted)] bg-[var(--calico-info-soft)] rounded-lg p-3";
const CLOSE_AFTER_MS = 2000;
// Codes the server answers with that have their own text; the rest read "generic".
const ERROR_CODES = ["CANCELLATION_DEADLINE_PASSED", "NO_SHOW_OPEN", "SESSION_CHANGED", "INVALID_STATUS"];

const chargedOf = (session) => (session.payments ?? [])
  .filter((p) => p.status === "paid")
  .reduce((acc, p) => acc + Number(p.amount), 0);

/** What goes back to the student and why, worked out with the server's rule. */
function refundFor(session, refundOnly) {
  if (refundOnly) {
    const due = (session.payments ?? [])
      .filter((p) => p.status === "paid")
      .reduce((acc, p) => acc + Number(p.refundAmount ?? p.amount), 0);
    return { rule: CANCELLATION_RULES.FULL, amount: due };
  }
  const rule = cancellationRuleFor({ role: "student", startTimestamp: session.startTimestamp });
  return { rule, amount: rule ? sessionRefund(rule, session.payments) : 0 };
}

/**
 * Cancels a session, three ways:
 *  - the student who booked: how much goes back (it depends on the time left),
 *    then the reason and, when there is a refund, how they want it;
 *  - the tutor: the reason;
 *  - the student, after the tutor or Calico canceled: only how they want it.
 */
export default function CancellationModal({ isOpen, onClose, ...rest }) {
  if (!isOpen || !rest.session) return null;
  return <CancellationDialog key={rest.session.id} onClose={onClose} {...rest} />;
}

function CancellationDialog({ onClose, session, onCancellationSuccess, currentUser }) {
  const { t, formatCurrency, formatDate } = useI18n();
  const isTutor = String(currentUser?.uid || currentUser?.id) === String(session.tutorId);
  const refundOnly = !isTutor && needsRefundMethod(session);

  const [step, setStep] = useState(refundOnly ? "form" : "confirm");
  const [refund, setRefund] = useState(() => (isTutor ? { rule: null, amount: 0 } : refundFor(session, refundOnly)));
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("");
  const [details, setDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const charged = chargedOf(session);
  // Booked on a prepaid package: hours go back to it, not money.
  const fromPackage = (session.payments ?? []).some(returnsHours);
  const isLate = refund.rule === CANCELLATION_RULES.LATE;
  const asksMethod = !isTutor && refund.amount > 0;
  const selected = METHODS.find((m) => m.value === method);
  const ready = (refundOnly || reason.trim())
    && (!asksMethod || (selected && (method !== "llave" || details.trim())));

  const submit = async () => {
    setLoading(true);
    setError(null);
    const res = await TutoringSessionService.cancelSession(session.id, {
      ...(refundOnly ? {} : { reason: reason.trim() }),
      ...(asksMethod ? { refundMethod: method } : {}),
      ...(asksMethod && details.trim() ? { refundMethodDetails: details.trim() } : {}),
      ...(asksMethod && !refundOnly ? { expectedRefund: refund.amount } : {}),
      ...(fromPackage && !isTutor && !isLate ? { expectHoursReturned: true } : {}),
    });
    setLoading(false);
    if (res.success) {
      setStep("done");
      if (onCancellationSuccess) setTimeout(() => onCancellationSuccess(res.session), CLOSE_AFTER_MS);
      return;
    }
    if (res.code === "REFUND_CHANGED") {
      // The last hour began while the window was open: show the new figure and ask again.
      setRefund({ rule: CANCELLATION_RULES.LATE, amount: res.refund });
      setError(t(`${NS}.errors.REFUND_CHANGED`, { amount: formatCurrency(res.refund, "COP") }));
      return;
    }
    if (res.code === "HOURS_NOT_RETURNED") {
      setRefund({ rule: CANCELLATION_RULES.LATE, amount: 0 });
      setError(t(`${NS}.errors.HOURS_NOT_RETURNED`));
      return;
    }
    setError(t(`${NS}.errors.${ERROR_CODES.includes(res.code) ? res.code : "generic"}`));
  };

  const refundText = () => {
    if (fromPackage) return t(`${NS}.package.${isLate ? "late" : "early"}`);
    if (charged === 0) return t(`${NS}.refund.nothingPaid`);
    const figures = {
      amount: formatCurrency(refund.amount, "COP"),
      paid: formatCurrency(charged, "COP"),
      percent: refund.rule ? refundPercentOf(refund.rule) : 0,
    };
    if (refundOnly) return t(`${NS}.refund.full`, figures);
    return t(`${NS}.refund.${refund.rule === CANCELLATION_RULES.LATE ? "late" : "early"}`, figures);
  };

  const refundBox = !isTutor && (
    <p
      role="status"
      className={`text-sm rounded-lg p-3 ${refund.rule === CANCELLATION_RULES.LATE
        ? "bg-[var(--calico-warning-soft)] text-[var(--calico-warning-text)]"
        : "bg-[var(--calico-info-soft)] text-[var(--calico-info-text)]"}`}
    >
      {refundText()}
    </p>
  );

  const others = isTutor
    ? (session.participants || []).map((p) => p.student?.name).filter(Boolean).join(", ")
    : session.tutor?.name;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(`${NS}.${refundOnly ? "refundMethodOnlyTitle" : "title"}`)}
      className="fixed inset-0 flex items-center justify-center z-50 p-4 bg-[var(--modal-backdrop)] backdrop-blur-xs"
    >
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-full overflow-y-auto">
        <div className={`px-6 py-4 ${refundOnly ? "bg-[var(--calico-info-soft)]" : "bg-[var(--calico-danger-soft)]"}`}>
          <h2 className={`text-lg font-semibold ${refundOnly ? "text-[var(--calico-info-text)]" : "text-[var(--calico-danger-strong)]"}`}>
            {t(`${NS}.${refundOnly ? "refundMethodOnlyTitle" : "title"}`)}
          </h2>
        </div>

        <div className="p-6 flex flex-col gap-6">
          {step === "confirm" && (
            <>
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 shrink-0 text-[var(--calico-danger)]" aria-hidden="true" />
                  <p className="text-[var(--calico-body-muted)]">{t(`${NS}.confirmTitle`)}</p>
                </div>
                <dl className="bg-[var(--calico-slate-50)] rounded-lg p-4 flex flex-col gap-2 text-sm">
                  {[
                    [t("common.course"), session.course?.name],
                    [t(isTutor ? "common.student" : "common.tutor"), others],
                    [t("common.date"), formatDate(session.startTimestamp)],
                  ].map(([label, value]) => (
                    <div key={label} className="flex gap-1">
                      <dt className="font-semibold text-[var(--calico-ink)]">{label}:</dt>
                      <dd>{value || "—"}</dd>
                    </div>
                  ))}
                </dl>
                {refundBox}
              </div>
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={onClose}>{t(`${NS}.keep`)}</Button>
                <Button variant="destructive" className="flex-1" onClick={() => setStep("form")}>{t("common.continue")}</Button>
              </div>
            </>
          )}

          {step === "form" && (
            <>
              <div className="flex flex-col gap-4">
                {refundOnly && refundBox}

                {!refundOnly && (
                  <div>
                    <label htmlFor="cancel-reason" className={LABEL}>
                      {t(`${NS}.${isTutor ? "tutorReasonLabel" : "reasonLabel"}`)} *
                    </label>
                    <textarea
                      id="cancel-reason"
                      value={reason}
                      maxLength={1000}
                      rows={3}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={t(`${NS}.${isTutor ? "tutorReasonPlaceholder" : "reasonPlaceholder"}`)}
                      className={`${FIELD} resize-none`}
                    />
                  </div>
                )}

                {isTutor && <p className={NOTE}>{t(`${NS}.${fromPackage ? "package.tutorHint" : "tutorCancelHint"}`)}</p>}

                {asksMethod && (
                  <fieldset className="flex flex-col gap-3">
                    <legend className={LABEL}>{t(`${NS}.refundMethodLabel`)} *</legend>
                    {METHODS.map(({ value, key }) => (
                      <label
                        key={value}
                        className="flex items-start gap-3 p-3 border border-[var(--calico-slate-300)] rounded-lg hover:bg-[var(--calico-slate-50)] cursor-pointer"
                      >
                        <input
                          type="radio"
                          name="refundMethod"
                          value={value}
                          checked={method === value}
                          onChange={() => { setMethod(value); setDetails(""); setError(null); }}
                          className="mt-1"
                        />
                        <span className="flex flex-col">
                          <span className="font-semibold text-[var(--calico-ink)]">{t(`${NS}.${key}.title`)}</span>
                          <span className="text-xs text-[var(--calico-body-muted)]">{t(`${NS}.${key}.subtitle`)}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}

                {asksMethod && selected?.withDetails && (
                  <div>
                    <label htmlFor="cancel-details" className={LABEL}>
                      {t(`${NS}.${selected.key}.detailLabel`)}{method === "llave" && " *"}
                    </label>
                    <input
                      id="cancel-details"
                      type="text"
                      value={details}
                      maxLength={200}
                      onChange={(e) => { setDetails(e.target.value); setError(null); }}
                      placeholder={t(`${NS}.${selected.key}.detailPlaceholder`)}
                      className={FIELD}
                    />
                  </div>
                )}
              </div>

              {error && (
                <p role="alert" className="bg-[var(--calico-danger-soft)] rounded-lg p-3 text-sm text-[var(--calico-danger-strong)]">{error}</p>
              )}

              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" disabled={loading} onClick={refundOnly ? onClose : () => setStep("confirm")}>
                  {t(refundOnly ? "common.close" : "common.back")}
                </Button>
                <Button variant={refundOnly ? "default" : "destructive"} className="flex-1" disabled={loading || !ready} onClick={submit}>
                  {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {t(`${NS}.${loading ? "processing" : refundOnly ? "confirmRefundBtn" : "confirmBtn"}`)}
                </Button>
              </div>
            </>
          )}

          {step === "done" && (
            <>
              <div className="flex flex-col items-center text-center gap-2">
                <div className="w-16 h-16 bg-[var(--calico-green-success-soft)] rounded-full flex items-center justify-center">
                  <Check className="w-8 h-8 text-[var(--calico-green-success-dark)]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[var(--calico-ink)]">{t(`${NS}.${refundOnly ? "refundSaved" : "success"}`)}</h3>
                <p className="text-sm text-[var(--calico-body-muted)]">
                  {isTutor
                    ? t(`${NS}.${fromPackage ? "package.tutorHint" : "tutorSuccessMessage"}`)
                    : refund.amount > 0
                      ? t(`${NS}.successRefund`, { amount: formatCurrency(refund.amount, "COP") })
                      : t(`${NS}.${fromPackage ? `package.${isLate ? "lateDone" : "earlyDone"}` : "successNoRefund"}`)}
                </p>
              </div>
              <Button className="w-full" onClick={onClose}>{t("common.close")}</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
