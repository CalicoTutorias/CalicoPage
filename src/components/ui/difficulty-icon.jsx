"use client"

import { useI18n } from "@/lib/i18n"
import { COURSE_LEVELS, isCourseLevel } from "@/shared/payments/course-level-pricing"
import { Tooltip } from "./tooltip"

const COLORS = [
  "text-[var(--calico-green-success-dark)]",
  "text-[var(--calico-orange-text)]",
  "text-[var(--calico-danger-strong)]",
]

/**
 * Difficulty of a course (`courses.complexity`): one, two or three filled bars.
 * The tooltip says the level and what it means. Nothing without a level.
 */
export function DifficultyIcon({ level, className }) {
  const { t } = useI18n()
  if (!isCourseLevel(level)) return null
  const filled = COURSE_LEVELS.indexOf(level) + 1
  const name = t(`courseLevel.${level}`)

  return (
    <Tooltip
      className={className}
      label={`${t("courseLevel.label")}: ${name}`}
      content={<><strong className="block">{name}</strong>{t(`courseLevel.meaning.${level}`)}</>}
    >
      <svg viewBox="0 0 18 16" className={`h-4 w-[1.125rem] ${COLORS[filled - 1]}`} aria-hidden="true" data-level={level}>
        {[0, 1, 2].map((bar) => (
          <rect
            key={bar}
            x={bar * 6.5 + 0.75} y={10 - bar * 4.6} width="3.5" height={5.25 + bar * 4.6} rx="1.25"
            fill={bar < filled ? "currentColor" : "var(--card)"} stroke="currentColor" strokeWidth="1.2"
          />
        ))}
      </svg>
    </Tooltip>
  )
}
