"use client"

import Link from "next/link"

import CourseArt from "@/app/components/CourseArt/CourseArt"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import { courseDetail } from "@/shared/courses/course-detail"
import { DifficultyIcon } from "./difficulty-icon"
import { StatusBadge } from "./status-badge"

/**
 * A course, low and horizontal, to compare many at a glance.
 *
 * - `mode="explore"` (student): the whole card opens it (`href` or `onSelect`).
 *   `tutorCount`, `priceFrom` and, without tutors, `action` ("Avísame").
 * - `mode="manage"` (tutor): `status` ({ key, label }), own `price`,
 *   `recommendedPrice`, `action` to edit it and `menu` with the rest.
 *
 * Prices come formatted. What is missing is left out: never a "0" or a "—".
 * `children` hold what a screen still needs under it (the price editor).
 */
export function CourseCard({
  mode = "explore", course, tutorCount, priceFrom, price, recommendedPrice, status, href, onSelect, action, menu,
  children, tone, className,
}) {
  const { t } = useI18n()
  const detail = courseDetail(course)
  const explore = mode === "explore"
  const unavailable = explore && tutorCount === 0

  const openLook =
    "text-left outline-none after:absolute after:inset-0 after:rounded-[var(--radius-lg)] focus-visible:after:ring-2 focus-visible:after:ring-[var(--role-text)]"
  const name = <span className="line-clamp-2 [overflow-wrap:anywhere]">{course.name}</span>
  const heading = href ? (
    <Link href={href} className={openLook}>{name}</Link>
  ) : onSelect ? (
    <button type="button" onClick={onSelect} className={cn(openLook, "cursor-pointer")}>{name}</button>
  ) : name

  const facts = explore
    ? [
        tutorCount > 0 && t(tutorCount === 1 ? "ui.course.tutorsOne" : "ui.course.tutorsOther", { count: tutorCount }),
        unavailable && t("courseCard.noTutorsAvailable"),
        priceFrom && t("ui.course.priceFrom", { price: priceFrom }),
      ]
    : [
        price && <strong key="price" className="font-semibold text-[var(--calico-ink)]">{t("ui.course.price", { price })}</strong>,
        recommendedPrice && t("ui.course.recommended", { price: recommendedPrice }),
      ]

  return (
    <article
      data-tone={tone}
      data-unavailable={unavailable || undefined}
      className={cn(
        "relative flex min-w-0 flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-3 transition-[border-color,box-shadow] motion-reduce:transition-none",
        (href || onSelect) && "hover:border-[var(--role-line)] hover:shadow-[var(--elev-1)]",
        unavailable && "bg-[var(--calico-slate-50)]",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <CourseArt
          name={course.name}
          code={course.code}
          className={cn("size-14 shrink-0 rounded-[var(--radius-md)]", unavailable && "opacity-60 grayscale")}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-[length:var(--type-body-sm)] font-semibold leading-[var(--leading-snug)] text-[var(--calico-ink)]">
            {heading}
          </h3>
          {detail && <p className="mt-0.5 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{detail}</p>}
          {explore && course.description && (
            <p className="mt-0.5 line-clamp-2 text-[length:var(--type-caption)] text-[var(--calico-ink)]">{course.description}</p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
            {status && <StatusBadge status={status.key}>{status.label}</StatusBadge>}
            {explore && <DifficultyIcon level={course.complexity} className="z-[2]" />}
            {facts.filter(Boolean).map((fact, index) => <span key={index}>{fact}</span>)}
          </div>
        </div>
        {menu && <div className="relative z-[2] -mr-1 -mt-1 shrink-0">{menu}</div>}
      </div>
      {action && <div className="relative z-[2] mt-auto flex flex-wrap items-center gap-2">{action}</div>}
      {children}
    </article>
  )
}
