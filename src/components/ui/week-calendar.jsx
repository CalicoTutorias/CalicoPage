"use client"

import { useMemo } from "react"
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react"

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
/** How each kind of block looks. */
const KINDS = {
  weekly: `${BLOCK}--recurring`,
  once: `${BLOCK}--one-time`,
  synced: `${BLOCK}--recurring ${BLOCK}--synced`,
  syncedOnce: `${BLOCK}--one-time ${BLOCK}--synced`,
  base: `${BLOCK}--recurring ${BLOCK}--base`,
  baseOnce: `${BLOCK}--one-time ${BLOCK}--base`,
  published: `${BLOCK}--recurring ${BLOCK}--synced ${BLOCK}--derived`,
  publishedOnce: `${BLOCK}--one-time ${BLOCK}--synced ${BLOCK}--derived`,
  dated: `${BLOCK}--dated`,
}
/** Drawn at full width over the others: they do not share the column. */
const OVERLAID = new Set(["published", "publishedOnce"])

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

function formatHourLabel(h, locale) {
  const d = new Date(Date.UTC(2000, 0, 1, h, 0, 0))
  return d.toLocaleTimeString(locale === "en" ? "en-US" : "es-ES", {
    hour: "numeric",
    minute: "2-digit",
    hour12: locale === "en",
    timeZone: "UTC", // `d` is built in UTC: in local time Colombia read 5 h less
  })
}

function weekRange(first, last, localeTag) {
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    return `${first.toLocaleDateString(localeTag, { day: "numeric" })} – ${last.toLocaleDateString(localeTag, { day: "numeric", month: "long", year: "numeric" })}`
  }
  const options = { day: "numeric", month: "short", year: "numeric" }
  return `${first.toLocaleDateString(localeTag, options)} – ${last.toLocaleDateString(localeTag, options)}`
}

/**
 * A week by hours, Sunday first. It only draws: the screen prepares the blocks
 * and does what they ask.
 *
 * - `date`: any day of the week; `onDateChange(date)` when the person moves.
 * - `blocks`: [{ key, day (0 = Sunday), start, end (minutes since midnight),
 *   kind, label, badge, badgeTitle, onEdit, onDelete }]. Without `onEdit` or
 *   `onDelete` those actions are not there. `kind` is one of KINDS.
 * - `onAdd(day, { start, end }?)`: from the "+" of a day, or with the hours that
 *   were clicked or dragged on the free space (with a finger, tapped).
 * - `labels`: { previousWeek, nextWeek, today, add, edit, remove, scrollHint }.
 */
export function WeekCalendar({ date, onDateChange, blocks, onAdd, labels, locale, tone }) {
  const localeTag = locale === "en" ? "en-US" : "es-ES"
  const days = useMemo(() => {
    const first = startOfWeekSunday(date)
    return Array.from({ length: 7 }, (_, i) => addDays(first, i))
  }, [date])
  const columns = useMemo(() => days.map((_, day) => blocks.filter((block) => block.day === day)), [days, blocks])
  const lanes = useMemo(() => columns.map((column) => layoutLanes(
    column.filter((block) => !OVERLAID.has(block.kind)).map(({ key, start, end }) => ({
      key, start, end: Math.max(end, start + MIN_BLOCK_MINUTES),
    })),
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

  const { draft, drawHandlers } = useBlockDrawing({
    grid: { start: hourRange.start * 60, end: hourRange.end * 60 },
    pixelsPerHour: PIXELS_PER_HOUR,
    busyOf: (day) => columns[day].map(({ start, end }) => ({ start, end })),
    onDraw: (day, range) => onAdd?.(day, range),
  })
  const today = new Date().toDateString()

  return (
    <div data-tone={tone}>
      <div className="week-calendar__toolbar">
        <Button variant="icon" aria-label={labels.previousWeek} onClick={() => onDateChange?.(addDays(date, -7))}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span className="week-calendar__range">{weekRange(days[0], days[6], localeTag)}</span>
        <Button variant="icon" aria-label={labels.nextWeek} onClick={() => onDateChange?.(addDays(date, 7))}>
          <ChevronRight aria-hidden="true" />
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onDateChange?.(new Date())}>{labels.today}</Button>
      </div>

      <div className="week-calendar__sheet">
        {/* Una sola grilla CSS para cabecera y columnas: comparten los anchos
            por construcción, en lugar de ser dos grids que se desincronizan. */}
        <div className="week-calendar__sheet-scroll">
          <div className="week-calendar__corner" aria-hidden />
          {days.map((day, index) => (
            <div
              key={index}
              className={cn("week-calendar__day-head", day.toDateString() === today && "week-calendar__day-head--today")}
            >
              <button type="button" className="week-calendar__day-main" onClick={() => onDateChange?.(day)}>
                <span className="week-calendar__dow">{day.toLocaleDateString(localeTag, { weekday: "short" })}</span>
                <span className="week-calendar__dom">{day.getDate()}</span>
              </button>
              <button type="button" className="week-calendar__add-mini" onClick={() => onAdd?.(index)} title={labels.add} aria-label={labels.add}>
                <Plus size={14} />
              </button>
            </div>
          ))}

          <div className="week-calendar__labels" style={{ height }}>
            {hours.map((hour) => (
              <div key={hour} className="week-calendar__hour-label">{formatHourLabel(hour, locale)}</div>
            ))}
          </div>

          {columns.map((column, day) => (
            <div key={day} className="week-calendar__col" style={{ height }} {...drawHandlers(day)}>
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
                  <div
                    key={block.key}
                    className={cn(BLOCK, KINDS[block.kind], shared && `${BLOCK}--narrow`)}
                    style={{
                      top: top(block.start),
                      height: Math.max((minutes / 60) * PIXELS_PER_HOUR, MIN_BLOCK_PX),
                      ...(shared ? { "--lane": lane.lane, "--lanes": lane.lanes } : {}),
                    }}
                  >
                    {block.onEdit && (
                      <button type="button" className="week-calendar__block-edit-hit" aria-label={labels.edit} title={labels.edit} onClick={block.onEdit} />
                    )}
                    <div className="week-calendar__block-inner">
                      <span className="week-calendar__block-time">{`${minutesToHHMM(block.start)}–${minutesToHHMM(block.end)}`}</span>
                      {block.badge && <span className="week-calendar__block-badge" title={block.badgeTitle}>{block.badge}</span>}
                      {block.label && <span className="week-calendar__block-label">{block.label}</span>}
                    </div>
                    {block.onDelete && (
                      <button
                        type="button"
                        className="week-calendar__block-del"
                        onClick={(event) => { event.stopPropagation(); block.onDelete() }}
                        title={labels.remove}
                        aria-label={labels.remove}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {labels.scrollHint && <p className="week-calendar__scroll-hint" role="note">{labels.scrollHint}</p>}
    </div>
  )
}
