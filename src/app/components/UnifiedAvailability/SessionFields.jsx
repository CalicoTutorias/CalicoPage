'use client';

import { FilterSelect, FilterTabs } from '@/components/ui/filters';
import { useI18n } from '@/lib/i18n';
import { PACKAGE_MIN_HOURS, PACKAGE_TIER_RANGES, discountSplit } from '@/shared/payments/package-math';
import { GROUP_SURCHARGE_TUTOR_SHARE } from '@/shared/payments/fees';
import { GROUP_MAX_SIZE, GROUP_SURCHARGE_RATE } from '@/shared/sessions/group-session';
import { MAX_HOURS_PER_DAY_LIMIT, SESSION_DURATIONS } from '@/shared/sessions/session-duration';

const upTo = (max) => Array.from({ length: max }, (_, i) => i + 1);
const LABEL = 'text-[length:var(--type-caption)] font-semibold text-[var(--calico-body-muted)]';
const HINT = 'text-[length:var(--type-caption)] text-[var(--calico-body-muted)]';

/**
 * How students may book this tutor: longest session, hours a day, people per
 * session (1 = no groups) and whether they agree with the hours packages.
 * Rules: src/shared/sessions/session-duration.js, group-session.js and
 * src/shared/payments/package-math.js.
 */
export default function SessionFields({ value, onChange }) {
  const { t } = useI18n();
  const change = (patch) => onChange({ ...value, ...patch });

  return (
    <>
      <section className="flex flex-col gap-[var(--space-3)]">
        <div>
          <h2 className="font-bold">{t('sessionPreferences.title')}</h2>
          <p className={HINT}>{t('sessionPreferences.description')}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <p className={LABEL} aria-hidden="true">{t('sessionPreferences.maxDuration')}</p>
          <FilterTabs
            label={t('sessionPreferences.maxDuration')}
            value={value.maxSessionMinutes}
            onChange={(maxSessionMinutes) => change({ maxSessionMinutes })}
            options={SESSION_DURATIONS.map((minutes) => ({ value: minutes, label: t(`sessionPreferences.upTo.${minutes}`) }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <FilterSelect
            label={t('sessionPreferences.maxHours')}
            value={value.maxHoursPerDay}
            onChange={(hours) => change({ maxHoursPerDay: Number(hours) })}
            // A tutor may have an older, higher limit: it stays on the list.
            options={upTo(Math.max(MAX_HOURS_PER_DAY_LIMIT, value.maxHoursPerDay)).map((hours) => ({ value: hours, label: `${hours} h` }))}
          />
          <p className={HINT}>{t('sessionPreferences.maxHoursHint')}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <FilterSelect
            label={t('sessionPreferences.group.label')}
            value={value.maxGroupSize}
            onChange={(size) => change({ maxGroupSize: Number(size) })}
            options={upTo(GROUP_MAX_SIZE).map((size) => ({
              value: size,
              label: size === 1 ? t('sessionPreferences.group.individualOnly') : t('sessionPreferences.group.upTo', { count: size }),
            }))}
          />
          <p className={HINT}>
            {t('sessionPreferences.group.hint', {
              surcharge: `${Math.round(GROUP_SURCHARGE_RATE * 100)}%`,
              share: `${Math.round(GROUP_SURCHARGE_RATE * GROUP_SURCHARGE_TUTOR_SHARE * 100)}%`,
            })}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-[var(--space-2)]">
        <h2 className="font-bold">{t('sessionPreferences.packages.label')}</h2>
        <p className={HINT}>{t('sessionPreferences.packages.hint', { min: PACKAGE_MIN_HOURS })}</p>
        <ul className={`list-disc pl-5 ${HINT}`}>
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
        <FilterTabs
          label={t('sessionPreferences.packages.label')}
          value={value.acceptsPackages}
          onChange={(agrees) => change({ acceptsPackages: agrees })}
          options={[
            { value: true, label: t('sessionPreferences.packages.agree') },
            { value: false, label: t('sessionPreferences.packages.disagree') },
          ]}
        />
        <p className={HINT}>{t('sessionPreferences.packages.disagreeHint')}</p>
      </section>
    </>
  );
}
