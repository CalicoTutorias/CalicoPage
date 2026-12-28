"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

const EDGE = 8

/**
 * Explains an icon. Opens with the pointer, the keyboard focus and a tap, and
 * closes with Escape or a tap elsewhere. A tap on it never reaches the card it
 * is in. Do not put anything essential, a link or a button in `content`.
 *
 * `children` is the icon; `label` its name for screen readers, which also get
 * `content` as the description.
 */
export function Tooltip({ content, label, children, className }) {
  const id = useId()
  const triggerRef = useRef(null)
  const bubbleRef = useRef(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => { if (event.key === "Escape") setOpen(false) }
    const onPress = (event) => { if (!triggerRef.current?.contains(event.target)) setOpen(false) }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPress)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPress)
    }
  }, [open])

  // Keeps the bubble inside the window when the icon is near an edge.
  useLayoutEffect(() => {
    const bubble = bubbleRef.current
    if (!open || !bubble) return
    bubble.style.setProperty("--shift", "0px")
    const { left, right } = bubble.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const shift = left < EDGE ? EDGE - left : right > width - EDGE ? width - EDGE - right : 0
    bubble.style.setProperty("--shift", `${shift}px`)
  }, [open])

  return (
    <span className={cn("relative inline-flex", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className="relative inline-flex cursor-help rounded-[var(--radius-xs)] outline-none after:absolute after:-inset-3 focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2"
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true) }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false) }}
        onFocus={(event) => { if (event.target.matches(":focus-visible")) setOpen(true) }}
        onBlur={() => setOpen(false)}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen((value) => (event.nativeEvent.pointerType === "mouse" ? true : !value))
        }}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation() }}
      >
        {children}
      </button>
      {open && (
        <span
          ref={bubbleRef}
          id={id}
          role="tooltip"
          className="pointer-events-none absolute bottom-[calc(100%+var(--space-1))] left-1/2 z-[var(--z-tooltip)] w-max max-w-56 -translate-x-[calc(50%-var(--shift,0px))] rounded-[var(--radius-sm)] bg-[var(--calico-ink)] px-3 py-2 text-left text-[length:var(--type-xs)] font-medium leading-[var(--leading-snug)] text-[var(--card)] shadow-[var(--elev-2)]"
        >
          {content}
        </span>
      )}
    </span>
  )
}
