import { cn } from "@/lib/utils"

const VALUE = {
  md: "text-[length:var(--type-page)]",
  lg: "text-[length:var(--type-h1)]",
}

/**
 * A number that says something by itself: what it counts (`label`), what it
 * means (`hint`) and how it moved (`change`, in words: "3 más que en
 * noviembre"). Without data (`value` null) it shows `empty`, a short sentence,
 * never a zero. It does not calculate anything and takes no icons.
 */
export function MetricCard({ label, value, hint, change, empty, size = "md", loading = false, className }) {
  const missing = value === null || value === undefined
  return (
    <div
      aria-busy={loading || undefined}
      className={cn(
        "flex min-w-0 flex-col rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)]",
        size === "lg" && "sm:p-[var(--space-4)]",
        className,
      )}
    >
      <p className="text-[length:var(--type-caption)] font-medium text-[var(--calico-body-muted)]">{label}</p>
      {loading ? (
        <span aria-hidden="true" className={cn("my-1 block h-[1.15em] w-2/3 animate-pulse rounded-[var(--radius-xs)] bg-[var(--calico-slate-100)] motion-reduce:animate-none", VALUE[size])} />
      ) : missing ? (
        <p className="my-1 text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">{empty}</p>
      ) : (
        <p className={cn(VALUE[size], "my-1 font-bold leading-[var(--leading-tight)] tracking-[-0.02em] text-[var(--calico-ink)] [overflow-wrap:anywhere]")}>
          {value}
        </p>
      )}
      {hint && <p className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{loading ? "\u00a0" : hint}</p>}
      {change && !loading && !missing && (
        <p className="mt-1 text-[length:var(--type-caption)] font-semibold text-[var(--role-text)]">{change}</p>
      )}
    </div>
  )
}
