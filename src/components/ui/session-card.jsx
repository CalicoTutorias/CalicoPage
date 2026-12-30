"use client"

import Link from "next/link"
import { CalendarDays, MapPin, Ticket, UserRound } from "lucide-react"

import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import { StatusBadge } from "./status-badge"

const Line = ({ Icon, children }) => (
  <span className="flex min-w-0 items-start gap-1.5">
    <Icon className="mt-[0.15em] size-3.5 shrink-0" aria-hidden="true" />
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </span>
)

/**
 * A tutoring session or an event, coming or past. Reads: subject, when, with
 * whom, state and one action. The whole card opens the detail (`href` or
 * `onOpen`); `action` stays apart from it.
 *
 * It decides nothing: the screen gives `status` ({ key, label }, with a key of
 * StatusBadge), `extra` states such as a review that is due, and the action
 * that fits the moment (rules in SessionsPanel/classifySessions.js). `note` is
 * one line on what to do and why, and `highlighted` makes the card stand out in
 * its list: only for something the person has to solve.
 */
export function SessionCard({
  kind = "session", title, start, end, person, status, extra, place, note, highlighted = false, action, href, onOpen, openLabel, tone, className,
}) {
  const { t, locale, formatDate } = useI18n()
  const localeTag = locale === "en" ? "en-US" : "es-CO"
  const hour = (value) => new Date(value).toLocaleTimeString(localeTag, { hour: "numeric", minute: "2-digit" })
  const isToday = start && new Date(start).toDateString() === new Date().toDateString()
  const day = isToday ? t("ui.session.today") : formatDate(start, { weekday: "short", day: "numeric", month: "short" })

  // The title is the control and its edge covers the card, so the action can
  // stay outside of it: a button inside a button is not valid.
  const openLook =
    "text-left font-semibold text-[var(--calico-ink)] outline-none after:absolute after:inset-0 after:rounded-[var(--radius-lg)] focus-visible:after:ring-2 focus-visible:after:ring-[var(--role-text)]"
  const heading = href ? (
    <Link href={href} aria-label={openLabel} className={openLook}>{title}</Link>
  ) : onOpen ? (
    <button type="button" onClick={onOpen} aria-label={openLabel} className={cn(openLook, "cursor-pointer")}>{title}</button>
  ) : (
    <span className="font-semibold text-[var(--calico-ink)]">{title}</span>
  )

  return (
    <article
      data-tone={tone}
      className={cn(
        "relative flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-lg)] border px-4 py-3 transition-colors motion-reduce:transition-none",
        highlighted
          ? "border-[var(--role-line)] bg-[var(--role-soft)] shadow-[var(--elev-1)]"
          : "border-[var(--calico-slate-200)] bg-[var(--card)]",
        (href || onOpen) && "hover:border-[var(--role-line)] hover:bg-[var(--role-soft)]",
        className,
      )}
    >
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-body-sm)] [overflow-wrap:anywhere]">
          {kind === "event" && <Ticket className="size-4 text-[var(--role-text)]" role="img" aria-label={t("ui.session.event")} />}
          {heading}
          {status && <StatusBadge status={status.key}>{status.label}</StatusBadge>}
          {extra && <StatusBadge status={extra.key}>{extra.label}</StatusBadge>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
          {start && <Line Icon={CalendarDays}>{`${day} · ${hour(start)}${end ? ` – ${hour(end)}` : ""}`}</Line>}
          {person && <Line Icon={UserRound}>{person}</Line>}
          {place && <Line Icon={MapPin}>{place}</Line>}
        </div>
        {note && <p className="mt-1.5 text-[length:var(--type-caption)] font-medium text-[var(--calico-ink)]">{note}</p>}
      </div>
      {action && <div className="relative z-[1] flex shrink-0">{action}</div>}
    </article>
  )
}
