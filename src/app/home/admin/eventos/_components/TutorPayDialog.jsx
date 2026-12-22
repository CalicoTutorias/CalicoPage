'use client';

import { useId, useState } from 'react';
import { AdminEventService } from '@/app/services/core/AdminEventService';
import { useI18n } from '@/lib/i18n';
import ConfirmDialog from './ConfirmDialog';
import { LEVEL_BASED_RULE, REPASO_POLICY } from '@/shared/payments/repaso-pricing';
import { HINT, INPUT, LABEL, errorKey } from './ui';

/**
 * What the tutors of a repaso are paid, editable on its own — the way to
 * correct it once the repaso has finished and the detail no longer offers
 * "edit". Same two fields as the "tutor pay" block of EventForm: a paid repaso
 * has a minimum per tutor (or tutors who don't charge), a free one only pays
 * what is typed here. The math lives in src/lib/payments/event-earnings.js.
 *
 * Mounted only while open, so every opening starts from what is stored.
 * Props: event (admin view); onClose(); onSaved(event).
 */
export default function TutorPayDialog({ event, onClose, onSaved }) {
  const { t } = useI18n();
  const fieldId = useId();
  const isFree = Number(event.price) === 0 && !event.requiresApproval;
  const levelRule = event.earningsRule === LEVEL_BASED_RULE;
  const payHint = levelRule ? 'tutorMinPayoutLevel' : 'tutorMinPayout';

  const [amount, setAmount] = useState(() => (event.tutorMinPayout == null ? '' : String(event.tutorMinPayout)));
  const [unpaid, setUnpaid] = useState(() => !isFree && Boolean(event.tutorsUnpaid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    const text = String(amount).trim();
    const value = text === '' ? null : Number(text);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      setError(t('admin.events.confirm.tutorPay.invalid'));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await AdminEventService.updateTutorPay(event.id, {
      // Free: the checkbox is not shown; an empty payment already means "nobody is paid".
      tutorMinPayout: unpaid ? event.tutorMinPayout ?? null : value,
      tutorsUnpaid: isFree ? false : unpaid,
    });
    setBusy(false);
    if (!res.success) {
      setError(res.error || t(errorKey(res, 'admin.events.errors.generic')));
      return;
    }
    onSaved(res.event);
  };

  return (
    <ConfirmDialog
      open
      title={t('admin.events.confirm.tutorPay.title')}
      message={t('admin.events.confirm.tutorPay.body')}
      confirmLabel={t('admin.events.confirm.tutorPay.confirm')}
      busy={busy}
      error={error}
      onConfirm={save}
      onCancel={onClose}
    >
      {!isFree && (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2 text-sm text-[var(--calico-ink)]">
            <input
              type="checkbox"
              checked={unpaid}
              onChange={(e) => setUnpaid(e.target.checked)}
              aria-describedby={`${fieldId}-unpaid-hint`}
              className="w-4 h-4 accent-[var(--calico-orange)]"
            />
            {t('admin.events.form.fields.tutorsUnpaid')}
          </label>
          <p id={`${fieldId}-unpaid-hint`} className={`${HINT} pl-6`}>{t(`admin.events.form.hints.${levelRule ? 'tutorsUnpaidLevel' : 'tutorsUnpaid'}`)}</p>
        </div>
      )}
      {!unpaid && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${fieldId}-amount`} className={LABEL}>
            {t(`admin.events.form.fields.${isFree ? 'tutorFreePayout' : 'tutorMinPayout'}`)}
          </label>
          <input
            id={`${fieldId}-amount`}
            type="number"
            inputMode="numeric"
            min={0}
            step={1000}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-describedby={`${fieldId}-amount-hint`}
            className={INPUT}
          />
          <p id={`${fieldId}-amount-hint`} className={HINT}>
            {t(`admin.events.form.hints.${isFree ? 'tutorPayFree' : payHint}`, {
              factor: REPASO_POLICY.tutorFactor,
              share: Math.round(REPASO_POLICY.extraTutorShare * 100),
              next: REPASO_POLICY.minStudents + 1,
            })}
          </p>
        </div>
      )}
    </ConfirmDialog>
  );
}
