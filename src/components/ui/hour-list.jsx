"use client"

import { useRef } from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

const MOVES = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

/**
 * The hours of a day, in order. `hours`: [{ id, label, content?, actionLabel? }];
 * `content` is what each one offers (a tutor, a price) and `actionLabel` the
 * words of its action. Picking one calls `onSelect(hour)`. The arrows move
 * between them.
 */
export function HourList({ hours, onSelect, label, tone, className }) {
  const listRef = useRef(null)

  const onKeyDown = (event) => {
    const buttons = [...listRef.current.querySelectorAll("button")]
    const from = buttons.indexOf(document.activeElement)
    if (!(event.key in MOVES) || from < 0) return
    event.preventDefault()
    buttons[from + MOVES[event.key]]?.focus()
  }

  return (
    <ul ref={listRef} aria-label={label} data-tone={tone} onKeyDown={onKeyDown} className={cn("flex flex-col gap-2", className)}>
      {hours.map((hour) => (
        <li key={hour.id}>
          <button
            type="button"
            onClick={() => onSelect(hour)}
            className="group flex min-h-12 w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-md)] border border-[var(--calico-slate-200)] bg-[var(--card)] px-4 py-2 text-left text-[length:var(--type-body-sm)] text-[var(--calico-ink)] outline-none transition-colors hover:border-[var(--role-line)] hover:bg-[var(--role-soft)] focus-visible:ring-2 focus-visible:ring-[var(--role-text)] motion-reduce:transition-none"
          >
            <span className="font-semibold tabular-nums">{hour.label}</span>
            {hour.content && <span className="min-w-0 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{hour.content}</span>}
            <span className="ml-auto inline-flex items-center gap-1 text-[length:var(--type-label)] font-semibold text-[var(--role-text)]">
              {hour.actionLabel}
              <ChevronRight className="size-4" aria-hidden="true" />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
