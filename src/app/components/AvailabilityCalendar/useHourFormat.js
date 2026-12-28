'use client';

import { useMemo } from 'react';
import { useI18n } from '@/lib/i18n';

/** "08:00 – 09:30" of an hour of the calendar (12-hour clock in English). */
export function useHourFormat() {
  const { t, locale } = useI18n();
  return useMemo(() => {
    const clock = new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-CO', locale === 'en'
      ? { hour: 'numeric', minute: '2-digit' }
      : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return ({ start, end }) => t('courseAvailability.timeRange', { start: clock.format(start), end: clock.format(end) });
  }, [t, locale]);
}
