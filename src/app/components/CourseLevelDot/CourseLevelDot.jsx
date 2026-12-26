'use client';

import { useState } from 'react';
import { useI18n } from '../../../lib/i18n';
import { isCourseLevel } from '../../../shared/payments/course-level-pricing';
import { cn } from '../../../lib/utils';
import './CourseLevelDot.css';

/**
 * Difficulty of a course (`courses.complexity`): a green, yellow or red dot whose
 * tooltip says Fácil, Intermedio or Difícil. Renders nothing for a course without one.
 *
 * It lives inside cards that are already buttons, so it is not one itself: the
 * tooltip opens on hover, on a tap (which does not open the card) and when the
 * card has the keyboard focus. Screen readers always get the text.
 */
export default function CourseLevelDot({ level, className }) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    if (!isCourseLevel(level)) return null;

    return (
        <span
            data-level={level}
            data-open={open || undefined}
            className={cn('course-level-dot', className)}
            onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }}
            onMouseLeave={() => setOpen(false)}
        >
            <span className="sr-only">{t('courseLevel.label')}: {t(`courseLevel.${level}`)}</span>
            <span className="course-level-dot__tooltip" aria-hidden="true">{t(`courseLevel.${level}`)}</span>
        </span>
    );
}
