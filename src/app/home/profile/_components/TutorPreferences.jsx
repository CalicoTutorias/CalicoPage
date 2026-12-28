'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarSync, Clock, Layers, Timer, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import CalendarService from '@/app/services/integrations/CalendarService';
import { maxHoursPerDayOf, maxSessionMinutesOf } from '@/shared/sessions/session-duration';
import { maxGroupSizeOf } from '@/shared/sessions/group-session';
import { acceptsPackages } from '@/shared/payments/package-math';
import routes from '@/routes';

/**
 * Read-only summary of the tutor's settings (plan F8.7): longest session, hours
 * per day, people per session, packages and Google Calendar. They are edited
 * only in Disponibilidad; the link takes the tutor there.
 */
export default function TutorPreferences() {
  const { t } = useI18n();
  const uid = useId();
  const [prefs, setPrefs] = useState(null);
  const [google, setGoogle] = useState(null); // 'connected' | 'notConnected' | 'unknown'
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
    CalendarService.checkConnection().catch(() => ({ status: 'error' })).then(({ connected, status }) => {
      if (active) setGoogle(connected ? 'connected' : status === 'error' ? 'unknown' : 'notConnected');
    });
    return () => { active = false; };
  }, []);

  // The labels are there from the start, so nothing below moves when the values arrive.
  const rows = [
    {
      icon: Timer,
      label: t('profile.preferences.maxDuration'),
      value: prefs && t(`sessionPreferences.upTo.${prefs.maxSessionMinutes}`),
    },
    {
      icon: Clock,
      label: t('profile.preferences.maxHours'),
      value: prefs && t('profile.preferences.hoursValue', { count: prefs.maxHoursPerDay }),
    },
    {
      icon: Users,
      label: t('sessionPreferences.group.label'),
      value: prefs && (prefs.maxGroupSize === 1
        ? t('sessionPreferences.group.individualOnly')
        : t('sessionPreferences.group.upTo', { count: prefs.maxGroupSize })),
    },
    {
      icon: Layers,
      label: t('sessionPreferences.packages.label'),
      value: prefs && t(`sessionPreferences.packages.${prefs.acceptsPackages ? 'agree' : 'disagree'}`),
    },
    {
      icon: CalendarSync,
      label: 'Google Calendar',
      value: google && t(`profile.preferences.google.${google}`),
    },
  ];

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="mt-[var(--space-3)] border-t border-[var(--calico-slate-200)] pt-[var(--space-3)]"
    >
      <h3 id={`${uid}-title`} className="mb-[var(--space-2)] text-[length:var(--type-body-sm)] font-bold text-[var(--calico-ink)]">
        {t('profile.preferences.title')}
      </h3>
      {loadError ? (
        <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{t('profile.preferences.loadError')}</p>
      ) : (
        <dl aria-busy={!prefs || undefined} className="grid grid-cols-2 gap-[var(--space-2)]">
          {rows.map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex min-w-0 items-start gap-2">
              <Icon className="mt-0.5 size-4 shrink-0 text-[var(--role-text)]" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{label}</dt>
                <dd className="text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)]">{value ?? '…'}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}
      <Button asChild variant="link" size="sm" className="mt-[var(--space-2)]">
        <Link href={routes.TUTOR_DISPONIBILIDAD}>
          {t('profile.preferences.edit')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}
