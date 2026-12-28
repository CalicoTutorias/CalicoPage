"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import styles from "./calendar.module.css"

/** "YYYY-MM-DD" of a date, by its own local day. */
export function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

const firstOfMonth = (date, months = 0) => new Date(date.getFullYear(), date.getMonth() + months, 1)
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
/** Monday first. */
const weekday = (date) => (date.getDay() + 6) % 7

/** The weeks of a month, with null where the day is of another one. */
function weeksOf(month) {
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [
    ...Array(weekday(month)).fill(null),
    ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
  ]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}

/**
 * Picks a day. `available` holds the keys (`dayKey`) of the days with free
 * hours: they are marked, and the rest are dimmed and cannot be picked. It does
 * not know why a day is free. Arrows move by day and week, PageUp and PageDown
 * by month, Home and End inside the week. `min` and `max` limit the months.
 */
export function MonthCalendar({ value, onChange, available, min, max, label, tone, className }) {
  const { t, locale } = useI18n()
  const localeTag = locale === "en" ? "en-US" : "es-CO"
  const [month, setMonth] = useState(() => firstOfMonth(value ?? min ?? new Date()))
  const [cursor, setCursor] = useState(null)
  const moveFocus = useRef(false)
  const gridRef = useRef(null)

  const valueKey = value ? dayKey(value) : null
  const isOut = (date) => (min && dayKey(date) < dayKey(min)) || (max && dayKey(date) > dayKey(max))
  const isFree = (date) => available.has(dayKey(date)) && !isOut(date)

  // The one day the Tab key stops at.
  const inMonth = (date) => date && firstOfMonth(date).getTime() === month.getTime()
  const stop = [cursor, value].find(inMonth) ?? month

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    gridRef.current?.querySelector('[tabindex="0"]')?.focus()
  }, [cursor])

  const canGo = (months) => {
    const target = firstOfMonth(month, months)
    if (min && target < firstOfMonth(min)) return false
    return !(max && target > firstOfMonth(max))
  }

  const onKeyDown = (event) => {
    const moves = {
      ArrowLeft: () => addDays(stop, -1),
      ArrowRight: () => addDays(stop, 1),
      ArrowUp: () => addDays(stop, -7),
      ArrowDown: () => addDays(stop, 7),
      Home: () => addDays(stop, -weekday(stop)),
      End: () => addDays(stop, 6 - weekday(stop)),
      PageUp: () => firstOfMonth(stop, -1),
      PageDown: () => firstOfMonth(stop, 1),
    }
    const next = moves[event.key]?.()
    if (!next) return
    event.preventDefault()
    if (min && firstOfMonth(next) < firstOfMonth(min)) return
    if (max && firstOfMonth(next) > firstOfMonth(max)) return
    moveFocus.current = true
    setCursor(next)
    setMonth(firstOfMonth(next))
  }

  const monthName = month.toLocaleDateString(localeTag, { month: "long", year: "numeric" })
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i)) // a Monday

  return (
    <div className={cn(styles.month, className)} data-tone={tone}>
      <div className={styles.monthHead}>
        <Button variant="icon" aria-label={t("ui.calendar.previousMonth")} disabled={!canGo(-1)} onClick={() => setMonth(firstOfMonth(month, -1))}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className={styles.monthName} aria-live="polite">{monthName}</p>
        <Button variant="icon" aria-label={t("ui.calendar.nextMonth")} disabled={!canGo(1)} onClick={() => setMonth(firstOfMonth(month, 1))}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <table ref={gridRef} role="grid" aria-label={label ?? monthName} className={styles.grid} onKeyDown={onKeyDown}>
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day.getDate()} scope="col" className={styles.weekday} abbr={day.toLocaleDateString(localeTag, { weekday: "long" })}>
                {day.toLocaleDateString(localeTag, { weekday: "short" }).replace(".", "")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(month).map((week, row) => (
            <tr key={row}>
              {week.map((day, column) => {
                if (!day) return <td key={column} />
                const key = dayKey(day)
                const free = isFree(day)
                const full = day.toLocaleDateString(localeTag, { weekday: "long", day: "numeric", month: "long" })
                return (
                  <td key={column} role="gridcell" className={styles.cell} aria-selected={key === valueKey}>
                    <button
                      type="button"
                      className={styles.day}
                      tabIndex={key === dayKey(stop) ? 0 : -1}
                      aria-disabled={!free || undefined}
                      aria-current={key === dayKey(new Date()) ? "date" : undefined}
                      aria-label={free ? full : t("ui.calendar.dayWithoutHours", { day: full })}
                      onClick={() => {
                        setCursor(day)
                        if (free) onChange(day)
                      }}
                    >
                      {day.getDate()}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
