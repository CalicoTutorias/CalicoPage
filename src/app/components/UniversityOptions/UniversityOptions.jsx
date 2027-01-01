'use client';

import { useI18n } from '@/lib/i18n';
import { OTHER_UNIVERSITY, UNIVERSITIES } from '@/shared/universities/universities';

/**
 * The options of a "your university" select: plain names, never logos.
 */
export default function UniversityOptions() {
  const { t } = useI18n();
  return (
    <>
      <option value="">{t('university.choice.none')}</option>
      {UNIVERSITIES.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      <option value={OTHER_UNIVERSITY}>{t('university.choice.other')}</option>
    </>
  );
}
