import {
  isHiddenForAvailability, isHiddenForMissingPhoto, isHiddenForOnboarding,
} from '@/shared/availability/listing-visibility';
import { formatHours } from '../AvailabilityStatus/AvailabilityStatus';

/** "a, b y c", in the language of the page. */
const listOf = (items, locale) => new Intl.ListFormat(locale === 'en' ? 'en' : 'es', { type: 'conjunction' }).format(items);

/** Why students do not find this tutor and what is missing, in one sentence: the server's `hiddenReasons`. */
export function hiddenText(availability, t, locale) {
  const missing = [];
  if (isHiddenForOnboarding(availability)) missing.push(t('availability.nudge.missingSteps'));
  if (isHiddenForMissingPhoto(availability)) missing.push(t('availability.nudge.missingPhoto'));
  if (isHiddenForAvailability(availability)) {
    missing.push(availability.hasAnyBlocks
      ? t('availability.nudge.missingHours', {
          hours: formatHours(availability.hours), min: availability.minListingHours, days: availability.windowDays,
        })
      : t('availability.nudge.missingSchedule'));
  }
  return t('availability.nudge.hidden', { what: listOf(missing, locale) });
}
