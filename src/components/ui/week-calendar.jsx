"use client"

import { useEffect, useMemo, useRef } from "react"
import { ChevronLeft, ChevronRight, Plus } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "./button"
import { useBlockDrawing } from "./use-block-drawing"
import "./week-calendar.css"

/* Rango visible por defecto. Si algún bloque empieza antes o termina después,
   el rango se amplía (ver `hourRange`) en vez de dibujar el bloque sobre la
   cabecera o fuera de la columna. */
const DEFAULT_START_HOUR = 6
const DEFAULT_END_HOUR = 22
const PIXELS_PER_HOUR = 48
const MIN_BLOCK_MINUTES = 15
const MIN_BLOCK_PX = 22

const BLOCK = "week-calendar__block"
/** Where a calendar that scrolls inside opens when the week is empty. */
const EMPTY_WEEK_HOUR = 8

export function startOfWeekSunday(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay())
}

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/** 510 → "08:30" */
export function minutesToHHMM(total) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
}

/**
 * Reparte en carriles los intervalos que se solapan dentro de una columna
 * (como Google Calendar): dos bloques a la misma hora se pintan lado a lado
 * en vez de uno encima del otro, donde el de abajo quedaba inalcanzable.
 *
 * @param {Array<{ key: string, start: number, end: number }>} items minutos
 * @returns {Map<string, { lane: number, lanes: number }>}
 */
export function layoutLanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end)
  const result = new Map()
  let cluster = []
  let laneEnds = []
  let clusterEnd = -Infinity

  const flush = () => {
    const lanes = laneEnds.length
    for (const it of cluster) result.set(it.key, { lane: it.lane, lanes })
    cluster = []
    laneEnds = []
    clusterEnd = -Infinity
  }

  for (const it of sorted) {
    if (cluster.length && it.start >= clusterEnd) flush()
    let lane = laneEnds.findIndex((end) => end <= it.start)
    if (lane < 0) {
      lane = laneEnds.length
      laneEnds.push(it.end)
    } else {
      laneEnds[lane] = it.end
    }
    cluster.push({ ...it, lane })
    clusterEnd = Math.max(clusterEnd, it.end)
  }
  flush()
  return result
}

function weekRange(first, last, localeTag) {
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    return `${first.toLocaleDateString(localeTag, { day: "numeric" })} – ${last.toLocaleDateString(localeTag, { day: "numeric", month: "long", year: "numeric" })}`
  }
  const options = { day: "numeric", month: "short", year: "numeric" }
  return `${first.toLocaleDateString(localeTag, options)} – ${last.toLocaleDateString(localeTag, options)}`
}

/**
 * A week by hours, Sunday first; on a phone, one day with the week on top. It
 * only draws: the screen prepares the blocks and does what they ask.
 *
 * - `date`: the day picked, on the phone the one shown; `onDateChange(date)`.
 * - `blocks`: [{ key, day (0 = Sunday), start, end (minutes since midnight),
 *   kind, label, badge, name, onOpen }]. `kind`: `free`, `free-once` (only that
 *   date), `booked` or `busy` (taken elsewhere). `name` says it all for screen
 *   readers.
 * - `onAdd(day, { start, end }?)`: from the "+" of a day, or with the hours that
 *   were clicked or dragged on the free space (with a finger, tapped).
 * - `legend`: [{ kind, label }]. `action`: a button beside the week.
 * - `labels`: { previousWeek, nextWeek, today, add }.
 *
 * Given a height by its container, the hours scroll under the days.
 */
export function WeekCalendar({ date, onDateChange, blocks, onAdd, labels, legend, action, locale, tone, className }) {
  const localeTag = locale === "en" ? "en-US" : "es-ES"
  const days = useMemo(() => {
    const first = startOfWeekSunday(date)
    return Array.from({ length: 7 }, (_, i) => addDays(first, i))
  }, [date])
  const columns = useMemo(() => days.map((_, day) => blocks.filter((block) => block.day === day)), [days, blocks])
  const lanes = useMemo(() => columns.map((column) => layoutLanes(
    column.map(({ key, start, end }) => ({ key, start, end: Math.max(end, start + MIN_BLOCK_MINUTES) })),
  )), [columns])

  const hourRange = useMemo(() => {
    const real = blocks.filter((block) => block.end > block.start)
    return {
      start: Math.max(0, Math.min(DEFAULT_START_HOUR, ...real.map((block) => Math.floor(block.start / 60)))),
      end: Math.min(24, Math.max(DEFAULT_END_HOUR, ...real.map((block) => Math.ceil(block.end / 60)))),
    }
  }, [blocks])
  const hours = Array.from({ length: hourRange.end - hourRange.start }, (_, i) => hourRange.start + i)
  const height = hours.length * PIXELS_PER_HOUR
  const top = (minutes) => ((minutes - hourRange.start * 60) / 60) * PIXELS_PER_HOUR

  // Opens at the first hours of the week, not at dawn. Only once: moving to
  // another week keeps the hour the person was looking at.
  const sheetRef = useRef(null)
  useEffect(() => {
    const first = Math.min(...blocks.map((block) => block.start), EMPTY_WEEK_HOUR * 60)
    sheetRef.current.scrollTop = Math.max(0, top(first) - PIXELS_PER_HOUR / 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { draft, drawHandlers } = useBlockDrawing({
    grid: { start: hourRange.start * 60, end: hourRange.end * 60 },
    pixelsPerHour: PIXELS_PER_HOUR,
    busyOf: (day) => columns[day].map(({ start, end }) => ({ start, end })),
    onDraw: (day, range) => onAdd?.(day, range),
  })
  const today = new Date().toDateString()
  const picked = date.getDay()

  return (
    <div data-tone={tone} className={cn("week-calendar", className)}>
      <div className="week-calendar__toolbar">
        <div className="week-calendar__nav">
          <Button variant="icon" aria-label={labels.previousWeek} onClick={() => onDateChange?.(addDays(date, -7))}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="week-calendar__range" aria-live="polite">{weekRange(days[0], days[6], localeTag)}</span>
          <Button variant="icon" aria-label={labels.nextWeek} onClick={() => onDateChange?.(addDays(date, 7))}>
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onDateChange?.(new Date())}>{labels.today}</Button>
        </div>
        {legend && (
          <ul className="week-calendar__legend">
            {legend.map(({ kind, label }) => (
              <li key={kind}>
                <span className={cn("week-calendar__swatch", `${BLOCK}--${kind}`)} aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        )}
        {action}
      </div>

      {/* Una sola grilla CSS para cabecera y columnas: comparten los anchos
          por construcción, en lugar de ser dos grids que se desincronizan. */}
      <div ref={sheetRef} className="week-calendar__sheet">
        <div className="week-calendar__days">
          <div className="week-calendar__corner" aria-hidden />
          {days.map((day, index) => (
            <div
              key={index}
              className={cn("week-calendar__day-head", day.toDateString() === today && "week-calendar__day-head--today")}
            >
              <button
                type="button"
                className="week-calendar__day-main"
                aria-label={day.toLocaleDateString(localeTag, { weekday: "long", day: "numeric", month: "long" })}
                aria-pressed={index === picked}
                aria-current={day.toDateString() === today ? "date" : undefined}
                onClick={() => onDateChange?.(day)}
              >
                <span className="week-calendar__dow">{day.toLocaleDateString(localeTag, { weekday: "short" })}</span>
                <span className="week-calendar__dom">{day.getDate()}</span>
                <span className="week-calendar__marks" aria-hidden="true">
                  {["free", "booked"].map((kind) => (
                    columns[index].some((block) => block.kind.startsWith(kind)) && <span key={kind} className={`week-calendar__mark--${kind}`} />
                  ))}
                </span>
              </button>
              <button type="button" className="week-calendar__add-mini" onClick={() => onAdd?.(index)} title={labels.add} aria-label={labels.add}>
                <Plus size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="week-calendar__labels" style={{ height }}>
          {hours.map((hour) => (
            <div key={hour} className="week-calendar__hour-label">{`${hour}:00`}</div>
          ))}
        </div>

        {columns.map((column, day) => (
          <div
            key={day}
            className={cn("week-calendar__col", day === picked && "week-calendar__col--picked")}
            style={{ height }}
            {...drawHandlers(day)}
          >
            <div className="week-calendar__col-bg" aria-hidden />
            {draft?.dow === day && (
              <div
                className="week-calendar__draft"
                style={{ top: top(draft.start), height: ((draft.end - draft.start) / 60) * PIXELS_PER_HOUR }}
                aria-hidden
              >
                {`${minutesToHHMM(draft.start)}–${minutesToHHMM(draft.end)}`}
              </div>
            )}
            {column.map((block) => {
              const lane = lanes[day].get(block.key)
              const shared = lane?.lanes > 1
              const minutes = Math.max(block.end - block.start, MIN_BLOCK_MINUTES)
              return (
                <button
                  key={block.key}
                  type="button"
                  aria-label={block.name}
                  onClick={block.onOpen}
                  className={cn(BLOCK, `${BLOCK}--${block.kind}`, shared && `${BLOCK}--narrow`, minutes <= 60 && `${BLOCK}--short`)}
                  style={{
                    top: top(block.start),
                    height: Math.max((minutes / 60) * PIXELS_PER_HOUR, MIN_BLOCK_PX),
                    ...(shared ? { "--lane": lane.lane, "--lanes": lane.lanes } : {}),
                  }}
                >
                  <span className="week-calendar__block-time">{`${minutesToHHMM(block.start)}–${minutesToHHMM(block.end)}`}</span>
                  {block.label && <span className="week-calendar__block-label">{block.label}</span>}
                  {block.badge && <span className="week-calendar__block-badge">{block.badge}</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
