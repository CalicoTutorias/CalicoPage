"use client"

import { useId, useRef } from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

const MOVES = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/**
 * Picks one of two to five options, applied at once. The arrows, Home and End
 * move between them. `options`: [{ value, label, count? }]. The screen keeps
 * the value. For more options use FilterSelect.
 */
export function FilterTabs({ label, options, value, onChange, tone, className }) {
  const listRef = useRef(null)
  const selected = Math.max(0, options.findIndex((option) => option.value === value))

  const onKeyDown = (event) => {
    let next = null
    if (event.key in MOVES) next = (selected + MOVES[event.key] + options.length) % options.length
    if (event.key === "Home") next = 0
    if (event.key === "End") next = options.length - 1
    if (next === null) return
    event.preventDefault()
    onChange(options[next].value)
    listRef.current.children[next].focus()
  }

  return (
    <div
      ref={listRef}
      role="radiogroup"
      aria-label={label}
      data-tone={tone}
      onKeyDown={onKeyDown}
      className={cn("flex max-w-full flex-wrap gap-1.5", className)}
    >
      {options.map((option, index) => {
        const checked = index === selected
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[length:var(--type-label)] font-semibold outline-none transition-colors motion-reduce:transition-none after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2",
              checked
                ? "border-[var(--role-solid)] bg-[var(--role-solid)] text-[var(--role-on-solid)]"
                : "border-[var(--calico-slate-300)] bg-[var(--card)] text-[var(--calico-ink)] hover:border-[var(--role-line)] hover:text-[var(--role-text)]",
            )}
          >
            {option.label}
            {option.count !== undefined && <span className="font-medium tabular-nums">{option.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** The same filter for more than five options: a native menu with its label on top. */
export function FilterSelect({ label, options, value, onChange, tone, className }) {
  const id = useId()
  return (
    <div data-tone={tone} className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[length:var(--type-caption)] font-semibold text-[var(--calico-body-muted)]">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-full cursor-pointer appearance-none truncate rounded-[var(--radius-md)] border border-[var(--calico-slate-300)] bg-[var(--card)] py-0 pl-3 pr-9 text-[length:var(--type-body-sm)] font-medium text-[var(--calico-ink)] outline-none hover:border-[var(--role-line)] focus-visible:ring-2 focus-visible:ring-[var(--role-text)]"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[var(--calico-body-muted)]" aria-hidden="true" />
      </div>
    </div>
  )
}
