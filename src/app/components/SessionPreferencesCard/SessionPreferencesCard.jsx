'use client';

/**
 * Tutor preferences for how students book them (on /tutor/disponibilidad):
 *  - longest session they accept: 1 h, 1 h 30 or 2 h (default 2 h);
 *  - max HOURS of tutoring per day (not number of sessions);
 *  - how many people they accept per session (1 = no group sessions, up to 6);
 *  - whether they agree with the discount of the hours packages.
 * Rules: src/shared/sessions/session-duration.js, group-session.js and
 * src/shared/payments/package-math.js. Saved
 * through PUT /api/schedules/me.
 */

import { useEffect, useId, useState } from 'react';
import { Clock, Layers, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import {
  MAX_HOURS_PER_DAY_LIMIT,
  SESSION_DURATIONS,
  maxHoursPerDayOf,
  maxSessionMinutesOf,
} from '@/shared/sessions/session-duration';
import { GROUP_MAX_SIZE, GROUP_SURCHARGE_RATE, maxGroupSizeOf } from '@/shared/sessions/group-session';
import { GROUP_SURCHARGE_TUTOR_SHARE } from '@/shared/payments/fees';
import { PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, acceptsPackages, discountSplit } from '@/shared/payments/package-math';

const GROUP_SIZES = Array.from({ length: GROUP_MAX_SIZE }, (_, i) => i + 1);

export default function SessionPreferencesCard({ className = '' }) {
  const { t } = useI18n();
  const uid = useId();
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(null); // the preferences as stored
  const [maxMinutes, setMaxMinutes] = useState(null);
  const [groupSize, setGroupSize] = useState(GROUP_MAX_SIZE);
  const [hours, setHours] = useState('');
  const [packages, setPackages] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { tone, text }

  useEffect(() => {
    let active = true;
    AvailabilityService.getMySchedule().then((res) => {
      if (!active) return;
      const current = {
        maxSessionMinutes: maxSessionMinutesOf(res.schedule),
        maxHoursPerDay: maxHoursPerDayOf(res.schedule),
        maxGroupSize: maxGroupSizeOf(res.schedule),
        acceptsPackages: acceptsPackages(res.schedule),
      };
      setSaved(current);
      setMaxMinutes(current.maxSessionMinutes);
      setGroupSize(current.maxGroupSize);
      setHours(String(current.maxHoursPerDay));
      setPackages(current.acceptsPackages);
      setLoaded(true);
    });
    return () => { active = false; };
  }, []);

  const hoursNum = Number(hours);
  const hoursValid = Number.isInteger(hoursNum) && hoursNum >= 1 && hoursNum <= MAX_HOURS_PER_DAY_LIMIT;
  const dirty = saved && (
    maxMinutes !== saved.maxSessionMinutes || hoursNum !== saved.maxHoursPerDay || groupSize !== saved.maxGroupSize
    || packages !== saved.acceptsPackages
  );

  const save = async (e) => {
    e.preventDefault();
    if (!hoursValid || !dirty) return;
    setSaving(true);
    setMessage(null);
    const next = {
      maxSessionMinutes: maxMinutes, maxHoursPerDay: hoursNum, maxGroupSize: groupSize, acceptsPackages: packages,
    };
    const res = await AvailabilityService.updateMySchedule(next);
    setSaving(false);
    if (res.success) {
      setSaved(next);
      setMessage({ tone: 'success', text: t('sessionPreferences.saved') });
    } else {
      setMessage({ tone: 'error', text: t('sessionPreferences.error') });
    }
  };

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className={`rounded-2xl border border-[var(--calico-blue-tutor-soft)] bg-white px-4 py-4 sm:px-5 shadow-sm ${className}`}
    >
      <div className="flex items-center gap-2 mb-1">
        <Clock className="w-4 h-4 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
        <h2 id={`${uid}-title`} className="text-base font-semibold text-gray-900">{t('sessionPreferences.title')}</h2>
      </div>
      <p className="text-sm text-gray-600 mb-4">{t('sessionPreferences.description')}</p>

      {!loaded ? (
        <p className="text-sm text-gray-400">{t('sessionPreferences.loading')}</p>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="text-sm font-medium text-gray-800 mb-1">{t('sessionPreferences.maxDuration')}</legend>
            <div className="flex flex-wrap gap-2">
              {SESSION_DURATIONS.map((minutes) => (
                <Button
                  key={minutes}
                  type="button"
                  size="sm"
                  variant={maxMinutes === minutes ? 'primary' : 'secondary'}
                  aria-pressed={maxMinutes === minutes}
                  onClick={() => setMaxMinutes(minutes)}
                >
                  {t(`sessionPreferences.upTo.${minutes}`)}
                </Button>
              ))}
            </div>
            <p className="text-xs text-gray-500">{t('sessionPreferences.maxDurationHint')}</p>
          </fieldset>

          <div className="flex flex-col gap-1 sm:max-w-xs">
            <label htmlFor={`${uid}-hours`} className="text-sm font-medium text-gray-800">{t('sessionPreferences.maxHours')}</label>
            <input
              id={`${uid}-hours`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_HOURS_PER_DAY_LIMIT}
              step={1}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              aria-invalid={!hoursValid}
              aria-describedby={`${uid}-hours-hint`}
              className="w-full rounded-[var(--control-radius)] border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--calico-blue-tutor)]"
            />
            <p id={`${uid}-hours-hint`} className={`text-xs ${hoursValid ? 'text-gray-500' : 'text-[var(--calico-danger-strong)]'}`}>
              {hoursValid ? t('sessionPreferences.maxHoursHint') : t('sessionPreferences.maxHoursInvalid', { max: MAX_HOURS_PER_DAY_LIMIT })}
            </p>
          </div>

          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="text-sm font-medium text-gray-800 mb-1 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
              {t('sessionPreferences.group.label')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {GROUP_SIZES.map((size) => (
                <Button
                  key={size}
                  type="button"
                  size="sm"
                  variant={groupSize === size ? 'primary' : 'secondary'}
                  aria-pressed={groupSize === size}
                  onClick={() => setGroupSize(size)}
                >
                  {size === 1 ? t('sessionPreferences.group.individualOnly') : t('sessionPreferences.group.upTo', { count: size })}
                </Button>
              ))}
            </div>
            <p className="text-xs text-gray-500">
              {t('sessionPreferences.group.hint', {
                surcharge: `${Math.round(GROUP_SURCHARGE_RATE * 100)}%`,
                share: `${Math.round(GROUP_SURCHARGE_RATE * GROUP_SURCHARGE_TUTOR_SHARE * 100)}%`,
              })}
            </p>
          </fieldset>

          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="text-sm font-medium text-gray-800 mb-1 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
              {t('sessionPreferences.packages.label')}
            </legend>
            <p className="text-xs text-gray-500">{t('sessionPreferences.packages.hint', { min: PACKAGE_MIN_HOURS })}</p>
            <ul className="list-disc pl-5 text-xs text-gray-600">
              {PACKAGE_TIER_RANGES.map((range) => (
                <li key={range.minHours}>
                  {t(`sessionPreferences.packages.${range.tutorSharePercent >= 100 ? 'tierTutor' : 'tierShared'}`, {
                    hours: t(`packageHours.${range.maxHours ? 'between' : 'from'}`, { min: range.minHours, max: range.maxHours }),
                    percent: range.discountPercent,
                    ...discountSplit(range),
                  })}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {[true, false].map((agrees) => (
                <Button
                  key={String(agrees)}
                  type="button"
                  size="sm"
                  variant={packages === agrees ? 'primary' : 'secondary'}
                  aria-pressed={packages === agrees}
                  onClick={() => setPackages(agrees)}
                >
                  {t(`sessionPreferences.packages.${agrees ? 'agree' : 'disagree'}`)}
                </Button>
              ))}
            </div>
            <p className="text-xs text-gray-500">{t('sessionPreferences.packages.disagreeHint')}</p>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={saving || !dirty || !hoursValid}>
              {saving ? t('sessionPreferences.saving') : t('sessionPreferences.save')}
            </Button>
            {message && (
              <p
                role={message.tone === 'error' ? 'alert' : 'status'}
                className={`text-sm ${message.tone === 'error' ? 'text-[var(--calico-danger-strong)]' : 'text-[var(--calico-green-success-dark)]'}`}
              >
                {message.text}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
