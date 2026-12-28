'use client';

/**
 * One line on the home of a tutor who finished the first steps: students stopped
 * finding them, or Google disconnected their calendar. It says exactly why and
 * takes them there. Renders nothing for a tutor who is up to date.
 */

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import {
  isHiddenForMissingPhoto, isHiddenForOnboarding, isHiddenFromStudents,
} from '@/shared/availability/listing-visibility';
import { ONBOARDING_STEP } from '@/shared/tutors/onboarding';
import { hiddenText } from './hiddenReasons';

export default function SetupNotice({ availability, lapsed, needsReconnect, className }) {
  const { t, locale } = useI18n();
  const hidden = isHiddenFromStudents(availability);
  const noSchedule = lapsed.includes(ONBOARDING_STEP.AVAILABILITY);
  // Without a schedule, connecting Google is only one way of publishing it, unless Google closed the connection.
  const noCalendar = lapsed.includes(ONBOARDING_STEP.CALENDAR) && (needsReconnect || !(hidden || noSchedule));
  if (!hidden && !noSchedule && !noCalendar) return null;

  const scheduleAction = noCalendar ? (needsReconnect ? 'reconnect' : 'connect')
    : noSchedule ? 'publish' : 'addHours';
  const [href, action] = isHiddenForOnboarding(availability) ? [routes.TUTOR_FIRST_STEPS, 'seeSteps']
    : isHiddenForMissingPhoto(availability) ? [`${routes.PROFILE}#${routes.PROFILE_PHOTO_ANCHOR}`, 'addPhoto']
    : [routes.TUTOR_DISPONIBILIDAD, scheduleAction];

  return (
    <Notice
      kind="warning"
      className={className}
      action={<Button asChild variant="secondary" size="sm"><Link href={href}>{t(`availability.nudge.${action}`)}</Link></Button>}
    >
      {hidden && <p>{hiddenText(availability, t, locale)}</p>}
      {!hidden && noSchedule && <p>{t('availability.nudge.noSchedule')}</p>}
      {noCalendar && <p>{t('availability.nudge.calendarLost')}</p>}
    </Notice>
  );
}
