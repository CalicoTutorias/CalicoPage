'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { useAuth } from '../../context/SecureAuthContext';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import CalendarService from '../../services/integrations/CalendarService';
import SettingsForm from './SettingsForm';
import { weeklyManualHours } from './weekBlocks';

/**
 * "Configuración": everything the tutor sets about how they are booked, in one
 * page. `publish`: they come to choose the Google calendar.
 */
export default function AvailabilitySettings({ publish = false }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [data, setData] = useState(null); // { schedule, connected, weeklyHours }
  const [loadFailed, setLoadFailed] = useState(false);
  const tutorKey = user?.uid || user?.id || user?.email || null;

  const load = useCallback(() => Promise.all([
    AvailabilityService.getAvailabilityWithFallback(tutorKey),
    CalendarService.getSchedule(),
  ]).then(([{ blocks, connected }, schedule]) => {
    setData({ schedule, connected, weeklyHours: weeklyManualHours(blocks) });
    setLoadFailed(false);
  }).catch((error) => {
    console.error('Error loading the settings:', error);
    setLoadFailed(true);
  }), [tutorKey]);

  useEffect(() => {
    if (!tutorKey) return undefined;
    load();
    // Google disconnected from this page.
    window.addEventListener('calendar-status-update', load);
    return () => window.removeEventListener('calendar-status-update', load);
  }, [tutorKey, load]);

  if (!data && !loadFailed) {
    return <div className="grid min-h-[60vh] place-items-center"><YarnLoader label={t('sessionPreferences.loading')} tone="tutor" /></div>;
  }

  return (
    <div className="mx-auto w-full max-w-[var(--app-shell-max-width)] px-[var(--space-3)] py-[var(--space-3)] md:px-[var(--space-4)]">
      <PageHeader
        back={{ href: routes.TUTOR_DISPONIBILIDAD, label: t('tutorAvailability.settings.back') }}
        title={t('tutorAvailability.settings.title')}
        subtitle={t('tutorAvailability.settings.subtitle')}
      />
      {data ? (
        <SettingsForm
          {...data}
          publish={publish && data.connected}
          // The calendar page publishes the hours and says how it went.
          onCalendarSaved={() => router.push(routes.TUTOR_DISPONIBILIDAD_SYNC)}
        />
      ) : (
        <Notice kind="error" action={<Button size="sm" onClick={load}>{t('common.retry')}</Button>}>
          {t('tutorAvailability.settings.loadError')}
        </Notice>
      )}
    </div>
  );
}
