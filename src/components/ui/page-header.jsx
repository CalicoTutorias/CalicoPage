import { cn } from "@/lib/utils"
import { BackButton } from "./back-button"

/** The title of a screen: 24px on phones, 30px on computers. One per page. */
export function PageTitle({ as: Tag = "h1", className, ...props }) {
  return (
    <Tag
      className={cn(
        "text-balance text-[length:var(--type-page)] font-bold leading-[var(--leading-tight)] tracking-[-0.02em] text-[var(--calico-ink)] [overflow-wrap:anywhere]",
        className,
      )}
      {...props}
    />
  )
}

/**
 * Top of a page: back, title, one line of help (only if it adds something) and
 * at most one main action. `back` takes the props of BackButton. `children` go
 * below, for data that identifies the page. The front page does not use it.
 */
export function PageHeader({ title, subtitle, back, action, children, className }) {
  return (
    <header className={cn("mb-[var(--space-4)] flex flex-col gap-[var(--space-2)]", className)}>
      {back && <BackButton {...back} />}
      <div className="flex flex-wrap items-end justify-between gap-x-[var(--space-4)] gap-y-[var(--space-2)]">
        <div className="min-w-0 max-w-full">
          <PageTitle>{title}</PageTitle>
          {subtitle && (
            <p className="mt-1 max-w-[var(--form-wide)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
              {subtitle}
            </p>
          )}
        </div>
        {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children}
    </header>
  )
}
