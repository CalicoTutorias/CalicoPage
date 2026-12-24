'use client';

import { Badge } from '../../../components/ui/badge';
import { useI18n } from '../../../lib/i18n';
import { isCourseLevel } from '../../../shared/payments/course-level-pricing';
import { cn } from '../../../lib/utils';

const TONE = {
    Introductory:
        'bg-[var(--calico-green-success-soft)] text-[color-mix(in_srgb,var(--calico-green-success-dark)_75%,var(--calico-ink))]',
    Foundational: 'bg-[var(--calico-warning-soft)] text-[var(--calico-warning-text)]',
    Challenging: 'bg-[var(--calico-danger-soft)] text-[var(--calico-danger-strong)]',
};

/**
 * Difficulty of a course (`courses.complexity`) as the student sees it: Fácil,
 * Intermedio or Difícil (plan F2.4). Renders nothing for a course without one.
 * `srLabel={false}` where a visible "Dificultad" already names it.
 */
export default function CourseLevelBadge({ level, className, srLabel = true }) {
    const { t } = useI18n();
    if (!isCourseLevel(level)) return null;

    return (
        <Badge className={cn('font-semibold', TONE[level], className)}>
            {srLabel ? <span className="sr-only">{t('courseLevel.label')}: </span> : null}
            {t(`courseLevel.${level}`)}
        </Badge>
    );
}
