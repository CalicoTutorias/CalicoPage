'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Layers, Timer, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { maxHoursPerDayOf, maxSessionMinutesOf } from '@/shared/sessions/session-duration';
import { maxGroupSizeOf } from '@/shared/sessions/group-session';
import { acceptsPackages } from '@/shared/payments/package-math';
import routes from '@/routes';

/**
 * Read-only summary of how students can book this tutor (plan F8.7): longest
 * session, hours per day and people per session. They are edited only in
 * Disponibilidad (SessionPreferencesCard); the button takes the tutor there.
 */
export default function TutorPreferencesCard({ delay = '0.1s' }) {
  const { t } = useI18n();
  const uid = useId();
  const [prefs, setPrefs] = useState(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    AvailabilityService.getMySchedule().then((res) => {
      if (!active) return;
      if (!res.success) {
        setLoadError(true);
        return;
      }
      // A tutor who never saved preferences has no schedule row: the helpers
      // return the same defaults the booking rules use.
      setPrefs({
        maxSessionMinutes: maxSessionMinutesOf(res.schedule),
        maxHoursPerDay: maxHoursPerDayOf(res.schedule),
        maxGroupSize: maxGroupSizeOf(res.schedule),
        acceptsPackages: acceptsPackages(res.schedule),
      });
    });
    return () => { active = false; };
  }, []);

  const rows = prefs
    ? [
        {
          icon: Timer,
          label: t('profile.preferences.maxDuration'),
          value: t(`sessionPreferences.upTo.${prefs.maxSessionMinutes}`),
        },
        {
          icon: Clock,
          label: t('profile.preferences.maxHours'),
          value: t('profile.preferences.hoursValue', { count: prefs.maxHoursPerDay }),
        },
        {
          icon: Users,
          label: t('sessionPreferences.group.label'),
          value: prefs.maxGroupSize === 1
            ? t('sessionPreferences.group.individualOnly')
            : t('sessionPreferences.group.upTo', { count: prefs.maxGroupSize }),
        },
        {
          icon: Layers,
          label: t('sessionPreferences.packages.label'),
          value: t(`sessionPreferences.packages.${prefs.acceptsPackages ? 'agree' : 'disagree'}`),
        },
      ]
    : [];

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="bg-white rounded-2xl shadow-sm px-5 py-5"
      data-reveal
      style={{ transitionDelay: delay }}
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 id={`${uid}-title`} className="text-xs font-semibold text-gray-400 uppercase tracking-widest">
          {t('profile.preferences.title')}
        </h2>
        <Button asChild type="button" variant="ghost" size="sm">
          <Link href={routes.TUTOR_DISPONIBILIDAD}>
            {t('profile.preferences.edit')}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      {loadError ? (
        <p className="text-sm text-gray-500">{t('profile.preferences.loadError')}</p>
      ) : !prefs ? (
        <p className="text-sm text-gray-400">{t('sessionPreferences.loading')}</p>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex items-start gap-2.5 min-w-0">
              <Icon className="w-4 h-4 mt-0.5 flex-shrink-0 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-xs text-gray-400">{label}</dt>
                <dd className="text-sm font-medium text-gray-800">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
