'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Repeat } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import { Button } from '../../../components/ui/button';
import WeekDayPicker, { weekDayName } from '../WeekDayPicker/WeekDayPicker';

/** "YYYY-MM-DD" of today, in the tutor's own time. */
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function minutesOf(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * New availability block: the same hours on one or several weekdays, or on a
 * single date. Styles come from UnifiedAvailability.css, the page that opens it.
 *
 * Render it only while it is open. Props:
 *   initial   – { dayOfWeek, date, startTime?, endTime? }  what the tutor picked in the grid
 *   onClose   – () => void
 *   onCreated – () => void, once saved; the window closes itself, or stays to say
 *               which days were skipped
 */
export default function AddAvailabilityModal({ initial, onClose, onCreated }) {
  const { t, locale } = useI18n();
  const [slot, setSlot] = useState({
    recurring: true,
    days: [initial.dayOfWeek],
    date: initial.date,
    startTime: initial.startTime ?? '',
    endTime: initial.endTime ?? '',
    label: '',
  });
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  // Days that already had a block at those hours; the others were saved.
  const [skippedDays, setSkippedDays] = useState([]);
  const change = (patch) => setSlot((s) => ({ ...s, ...patch }));

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const validate = () => {
    const { startTime, endTime } = slot;
    const found = [];
    if (slot.recurring && slot.days.length === 0) found.push('validationNoDays');
    if (!startTime) found.push('validationStartRequired');
    if (!endTime) found.push('validationEndRequired');
    if (startTime && endTime) {
      if (startTime >= endTime) found.push('validationEndAfterStart');
      else if (minutesOf(endTime) - minutesOf(startTime) < 60) found.push('validationMinHour');
    }
    if (!slot.recurring) {
      if (!slot.date) found.push('validationSpecificDateRequired');
      else if (slot.date < todayIso()) found.push('validationNoPast');
    }
    return found.map((key) => t(`tutorAvailability.${key}`));
  };

  const handleSave = async () => {
    const invalid = validate();
    setErrors(invalid);
    if (invalid.length > 0) return;

    setSaving(true);
    const result = await AvailabilityService.createAvailability({
      recurring: slot.recurring,
      startTime: slot.startTime,
      endTime: slot.endTime,
      label: slot.label.trim() || undefined,
      ...(slot.recurring ? { daysOfWeek: slot.days } : { specificDate: slot.date }),
    });
    setSaving(false);

    if (!result.success) {
      setErrors([
        result.code === 'OVERLAP'
          ? t('tutorAvailability.editOverlapError')
          : result.error || t('tutorAvailability.errorCreatingEvent'),
      ]);
      return;
    }
    onCreated();
    if (result.skippedDays.length > 0) setSkippedDays(result.skippedDays);
    else onClose();
  };

  if (skippedDays.length > 0) {
    const days = new Intl.ListFormat(locale).format(skippedDays.map((day) => weekDayName(day, locale)));
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={t('tutorAvailability.skippedDaysTitle')}
          className="modal-content"
          onClick={(e) => e.stopPropagation()}
        >
          <h3>{t('tutorAvailability.skippedDaysTitle')}</h3>
          <p>{t('tutorAvailability.skippedDaysNotice', { days })}</p>
          <div className="modal-actions">
            <Button autoFocus onClick={onClose}>{t('tutorAvailability.skippedDaysOk')}</Button>
          </div>
        </div>
      </div>
    );
  }

  const typeOption = (recurring, label, Icon) => (
    <button
      type="button"
      aria-pressed={slot.recurring === recurring}
      className={[
        'recurring-toggle__option',
        slot.recurring === recurring ? 'recurring-toggle__option--active' : '',
        recurring ? '' : 'recurring-toggle__option--once',
      ].filter(Boolean).join(' ')}
      onClick={() => change({ recurring })}
    >
      <Icon size={14} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <div className="modal-overlay" onClick={() => { if (!saving) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('tutorAvailability.addAvailabilitySlot')}
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{t('tutorAvailability.addAvailabilitySlot')}</h3>

        <div className="form-group">
          <span className="form-label">{t('tutorAvailability.recurringTypeLabel')}</span>
          <div className="recurring-toggle">
            {typeOption(true, t('tutorAvailability.recurringOption'), Repeat)}
            {typeOption(false, t('tutorAvailability.onceOption'), CalendarDays)}
          </div>
        </div>

        {slot.recurring ? (
          <div className="form-group">
            <span className="form-label">{t('tutorAvailability.daysLabel')}</span>
            <WeekDayPicker
              label={t('tutorAvailability.daysLabel')}
              value={slot.days}
              onChange={(days) => change({ days })}
            />
          </div>
        ) : (
          <div className="form-group">
            <label htmlFor="slot-date">{t('tutorAvailability.specificDateLabel')}</label>
            <input
              id="slot-date"
              type="date"
              value={slot.date}
              min={todayIso()}
              onChange={(e) => change({ date: e.target.value })}
            />
          </div>
        )}

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="slot-start-time">{t('tutorAvailability.startTimeLabel')}</label>
            <input
              id="slot-start-time"
              type="time"
              value={slot.startTime}
              onChange={(e) => change({ startTime: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label htmlFor="slot-end-time">{t('tutorAvailability.endTimeLabel')}</label>
            <input
              id="slot-end-time"
              type="time"
              value={slot.endTime}
              onChange={(e) => change({ endTime: e.target.value })}
            />
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="slot-label">
            {t('tutorAvailability.blockLabelLabel')}{' '}
            <span className="form-label--optional">{t('tutorAvailability.blockLabelOptional')}</span>
          </label>
          <input
            id="slot-label"
            type="text"
            maxLength={160}
            value={slot.label}
            onChange={(e) => change({ label: e.target.value })}
            placeholder={t('tutorAvailability.blockLabelPlaceholder')}
          />
        </div>

        {errors.length > 0 && (
          <div className="validation-errors" role="alert">
            {errors.map((error) => (
              <p key={error} className="error-text">{error}</p>
            ))}
          </div>
        )}

        <div className="modal-actions">
          <Button id="cancel-slot-btn" variant="secondary" onClick={onClose} disabled={saving}>
            {t('tutorAvailability.cancel')}
          </Button>
          <Button id="save-slot-btn" variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? t('tutorAvailability.creating') : t('tutorAvailability.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
