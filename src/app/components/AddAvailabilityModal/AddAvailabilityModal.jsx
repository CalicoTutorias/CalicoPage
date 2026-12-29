'use client';

import { useId, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterSelect, FilterTabs } from '@/components/ui/filters';
import { minutesToHHMM } from '@/components/ui/week-calendar';
import { useI18n } from '@/lib/i18n';
import { WEEK_DAYS } from '@/shared/availability/working-hours';
import { specificDateToIso } from '@/shared/availability/bookable-blocks';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import { Dialog } from '@/components/ui/dialog';
import { timeToMinutes, toLocalIso } from '../UnifiedAvailability/weekBlocks';
import WeekDayPicker, { weekDayName } from '../WeekDayPicker/WeekDayPicker';

const FIELD =
  'h-11 w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] bg-[var(--card)] px-3 text-[length:var(--type-body-sm)] text-[var(--calico-ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)]';

function Field({ label, ...props }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[length:var(--type-caption)] font-semibold text-[var(--calico-body-muted)]">{label}</label>
      <input id={id} className={FIELD} {...props} />
    </div>
  );
}

/** What the window starts with: a block already there, or the hours picked on the calendar. */
function startingSlot(block, initial) {
  if (!block) {
    return {
      recurring: true, days: [initial.dayOfWeek], date: initial.date,
      startTime: initial.startTime ?? '', endTime: initial.endTime ?? '', label: '',
    };
  }
  return {
    recurring: block.recurring !== false,
    days: [block.dayOfWeek],
    date: specificDateToIso(block.specificDate) ?? '',
    startTime: minutesToHHMM(timeToMinutes(block.startTime)),
    endTime: minutesToHHMM(timeToMinutes(block.endTime)),
    label: block.label?.trim() ?? '',
  };
}

/**
 * Free hours: new ones, the same on one or several weekdays or on a single
 * date, or a `block` already there, to change or remove it.
 *
 * Render it only while it is open. Props:
 *   initial   – { dayOfWeek, date, startTime?, endTime? }  what the tutor picked, for new hours
 *   block     – the availability row to edit, instead of `initial`
 *   note      – a sentence about where the block comes from
 *   onClose   – () => void
 *   onChanged – () => void, once saved or removed; the window closes itself, or
 *               stays to say which days were skipped
 */
export default function AddAvailabilityModal({ initial, block, note, onClose, onChanged }) {
  const { t, locale } = useI18n();
  const [slot, setSlot] = useState(() => startingSlot(block, initial));
  const [errors, setErrors] = useState([]);
  const [working, setWorking] = useState(null); // 'save' | 'remove'
  // Days that already had a block at those hours; the others were saved.
  const [skippedDays, setSkippedDays] = useState([]);
  const change = (patch) => setSlot((s) => ({ ...s, ...patch }));

  const validate = () => {
    const { startTime, endTime } = slot;
    const found = [];
    if (slot.recurring && slot.days.length === 0) found.push('validationNoDays');
    if (!startTime) found.push('validationStartRequired');
    if (!endTime) found.push('validationEndRequired');
    if (startTime && endTime) {
      if (startTime >= endTime) found.push('validationEndAfterStart');
      else if (timeToMinutes(endTime) - timeToMinutes(startTime) < 60) found.push('validationMinHour');
    }
    if (!slot.recurring) {
      if (!slot.date) found.push('validationSpecificDateRequired');
      else if (!block && slot.date < toLocalIso(new Date())) found.push('validationNoPast');
    }
    return found.map((key) => t(`tutorAvailability.${key}`));
  };

  const create = () => AvailabilityService.createAvailability({
    recurring: slot.recurring,
    startTime: slot.startTime,
    endTime: slot.endTime,
    label: slot.label.trim() || undefined,
    ...(slot.recurring ? { daysOfWeek: slot.days } : { specificDate: slot.date }),
  });

  const update = () => AvailabilityService.updateAvailability(block.id, {
    recurring: slot.recurring,
    startTime: slot.startTime,
    endTime: slot.endTime,
    label: slot.label.trim() || null,
    ...(slot.recurring ? { dayOfWeek: slot.days[0], specificDate: null } : { specificDate: slot.date }),
  });

  const run = async (kind, request) => {
    setErrors([]);
    setWorking(kind);
    const result = await request();
    setWorking(null);
    if (!result.success) {
      setErrors([
        result.code === 'OVERLAP' ? t('tutorAvailability.editOverlapError') : result.error || t('tutorAvailability.editSaveError'),
      ]);
      return;
    }
    onChanged();
    if (result.skippedDays?.length > 0) setSkippedDays(result.skippedDays);
    else onClose();
  };

  const save = (event) => {
    event.preventDefault();
    const invalid = validate();
    setErrors(invalid);
    if (invalid.length === 0) run('save', block ? update : create);
  };
  const close = () => { if (!working) onClose(); };

  if (skippedDays.length > 0) {
    const days = new Intl.ListFormat(locale).format(skippedDays.map((day) => weekDayName(day, locale)));
    return (
      <Dialog
        tone="tutor"
        title={t('tutorAvailability.skippedDaysTitle')}
        onClose={onClose}
        footer={<Button onClick={onClose}>{t('tutorAvailability.skippedDaysOk')}</Button>}
      >
        <p role="status" className="text-[length:var(--type-body-sm)]">{t('tutorAvailability.skippedDaysNotice', { days })}</p>
      </Dialog>
    );
  }

  const formId = `availability-${block?.id ?? 'new'}`;
  return (
    <Dialog
      tone="tutor"
      title={t(block ? 'tutorAvailability.editBlockTitle' : 'tutorAvailability.addSlot')}
      onClose={close}
      footer={(
        <>
          {block && (
            <Button
              variant="danger"
              className="mr-auto max-sm:px-3"
              loading={working === 'remove'}
              disabled={Boolean(working)}
              onClick={() => run('remove', () => AvailabilityService.deleteAvailability(block.id))}
            >
              <Trash2 className="max-sm:hidden" aria-hidden="true" />
              {t('tutorAvailability.removeBlock')}
            </Button>
          )}
          <Button variant="text" className={block && 'max-sm:hidden'} onClick={close} disabled={Boolean(working)}>{t('tutorAvailability.cancel')}</Button>
          <Button type="submit" form={formId} loading={working === 'save'} disabled={Boolean(working)}>{t('tutorAvailability.save')}</Button>
        </>
      )}
    >
      <form id={formId} onSubmit={save} noValidate className="flex flex-col gap-[var(--space-3)] pt-1">
        {note && <p className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{note}</p>}
        <FilterTabs
          label={t('tutorAvailability.recurringTypeLabel')}
          value={slot.recurring ? 'weekly' : 'once'}
          onChange={(value) => change({ recurring: value === 'weekly' })}
          options={[
            { value: 'weekly', label: t('tutorAvailability.recurringOption') },
            { value: 'once', label: t('tutorAvailability.onceOption') },
          ]}
        />

        {!slot.recurring ? (
          <Field
            label={t('tutorAvailability.specificDateLabel')}
            type="date"
            value={slot.date}
            min={block ? undefined : toLocalIso(new Date())}
            onChange={(e) => change({ date: e.target.value })}
          />
        ) : block ? (
          <FilterSelect
            label={t('tutorAvailability.editDayOfWeekLabel')}
            value={slot.days[0]}
            onChange={(day) => change({ days: [Number(day)] })}
            options={WEEK_DAYS.map((day) => ({ value: day, label: weekDayName(day, locale) }))}
          />
        ) : (
          <WeekDayPicker label={t('tutorAvailability.daysLabel')} value={slot.days} onChange={(days) => change({ days })} />
        )}

        <div className="grid grid-cols-2 gap-[var(--space-2)]">
          <Field
            label={t('tutorAvailability.startTimeLabel')}
            type="time"
            value={slot.startTime}
            onChange={(e) => change({ startTime: e.target.value })}
          />
          <Field
            label={t('tutorAvailability.endTimeLabel')}
            type="time"
            value={slot.endTime}
            onChange={(e) => change({ endTime: e.target.value })}
          />
        </div>

        <Field
          label={t('tutorAvailability.blockLabelLabel')}
          type="text"
          maxLength={160}
          value={slot.label}
          placeholder={t('tutorAvailability.blockLabelPlaceholder')}
          onChange={(e) => change({ label: e.target.value })}
        />

        {errors.length > 0 && (
          <div role="alert" className="text-[length:var(--type-caption)] font-medium text-[var(--calico-danger-strong)]">
            {errors.map((error) => <p key={error}>{error}</p>)}
          </div>
        )}
      </form>
    </Dialog>
  );
}
