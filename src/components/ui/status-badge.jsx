import { cn } from "@/lib/utils"

const AMBER = "bg-[var(--calico-warning-soft)] text-[var(--calico-warning-text)]"
const GREY = "bg-[var(--calico-slate-100)] text-[var(--calico-slate-700)]"

const TONES = {
  pending: AMBER,
  review: AMBER,
  confirmed: "bg-[var(--role-soft)] text-[var(--role-text)]",
  live: "bg-[var(--calico-green-success-soft)] text-[var(--calico-green-success-text)]",
  completed: GREY,
  paused: GREY,
  canceled: "bg-[var(--calico-danger-soft)] text-[var(--calico-danger-strong)]",
}

/**
 * The state of a session, an event or a course: the same state looks the same
 * everywhere. `children` is its name, always in words. The list is closed:
 * screens do not add states.
 */
export function StatusBadge({ status, children, tone, className }) {
  return (
    <span
      data-tone={tone}
      data-status={status}
      className={cn(
        "inline-flex w-fit shrink-0 items-center rounded-full px-2 py-0.5 text-[length:var(--type-xs)] font-semibold leading-[1.4]",
        TONES[status],
        className,
      )}
    >
      {children}
    </span>
  )
}
