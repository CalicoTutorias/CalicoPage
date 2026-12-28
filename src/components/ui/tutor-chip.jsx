"use client"

import Link from "next/link"
import { Star } from "lucide-react"

import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import routes from "@/routes"
import { Avatar, AvatarFallback, AvatarImage } from "./avatar"

const SIZES = {
  sm: { photo: "size-8", name: "text-[length:var(--type-label)]" },
  md: { photo: "size-11", name: "text-[length:var(--type-body-sm)]" },
}

const initials = (name) =>
  String(name ?? "").trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()

/**
 * A tutor, anywhere: photo and name are one link to the profile. Without
 * reviews it says so instead of showing a zero. `price` comes formatted. Leave
 * `rating` and `reviewCount` out where they are not known. Never give it an
 * email or a phone: `name` is all it shows.
 */
export function TutorChip({ tutorId, name, photoUrl, rating, reviewCount, price, size = "md", className }) {
  const { t, locale } = useI18n()
  const look = SIZES[size]
  const isNew = reviewCount === 0
  const stars = reviewCount > 0 && rating
    ? Number(rating).toLocaleString(locale === "en" ? "en-US" : "es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null

  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <Link
        href={routes.TUTOR_DETAIL(tutorId)}
        className={cn(
          "group flex min-h-11 min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2",
          look.name,
        )}
      >
        <Avatar className={look.photo}>
          {photoUrl && <AvatarImage src={photoUrl} alt="" className="object-cover" />}
          <AvatarFallback className="bg-[var(--role-soft)] text-[length:var(--type-xs)] font-bold text-[var(--role-text)]" aria-hidden="true">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 font-semibold text-[var(--calico-ink)] underline-offset-4 [overflow-wrap:anywhere] group-hover:underline">
          {name}
        </span>
      </Link>
      {(stars || isNew || price) && (
        <span className="ml-auto flex shrink-0 flex-col items-end text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
          {price && <span className="font-semibold text-[var(--calico-ink)]">{price}</span>}
          {stars && (
            <span className="inline-flex items-center gap-1">
              <Star className="size-3.5 fill-[var(--calico-orange)] text-[var(--calico-orange)]" aria-hidden="true" />
              <span className="sr-only">{t("ui.tutor.rating")}</span>
              {stars} ({reviewCount})
            </span>
          )}
          {isNew && <span>{t("ui.tutor.new")}</span>}
        </span>
      )}
    </div>
  )
}
