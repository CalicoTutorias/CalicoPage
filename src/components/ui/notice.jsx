"use client"

import { CircleAlert, Info, TriangleAlert, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"
import { Button } from "./button"

const KINDS = {
  help: { Icon: Info, look: "bg-[var(--role-soft)]", icon: "text-[var(--role-text)]" },
  warning: { Icon: TriangleAlert, look: "bg-[var(--calico-warning-soft)]", icon: "text-[var(--calico-warning-text)]" },
  error: { Icon: CircleAlert, look: "bg-[var(--calico-danger-soft)]", icon: "text-[var(--calico-danger-strong)]" },
}

/**
 * Tells something in the page, as wide as its content and one per view.
 * `help` explains or suggests, `warning` is something to solve, `error` is
 * something that failed or will be lost (read out at once by screen readers).
 */
export function Notice({ kind = "help", title, children, action, onDismiss, tone, className }) {
  const { t } = useI18n()
  const { Icon, look, icon } = KINDS[kind]
  return (
    <div
      role={kind === "error" ? "alert" : "note"}
      data-tone={tone}
      className={cn(
        "flex items-start gap-3 rounded-[var(--radius-lg)] px-[var(--space-3)] py-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-ink)]",
        look,
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", icon)} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 max-w-[var(--form-wide)]">
          {title && <p className="font-semibold">{title}</p>}
          {children && <div>{children}</div>}
        </div>
        {action}
      </div>
      {onDismiss && (
        <Button variant="icon" size="sm" className="-mr-2 -mt-1" aria-label={t("common.close")} onClick={onDismiss}>
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
