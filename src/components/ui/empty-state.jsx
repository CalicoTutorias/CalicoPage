import CalicoCat from "@/app/components/BrandMotion/CalicoCat"
import { cn } from "@/lib/utils"

/** When there is nothing to show: the cat, what happens and one thing to do. */
export function EmptyState({ scene, title, text, action, as: Title = "p", className }) {
  return (
    <div className={cn("flex flex-col items-center px-4 py-[var(--space-5)] text-center", className)}>
      <CalicoCat scene={scene} className="[--cat-height:8rem]" />
      <Title className="mt-[var(--space-2)] text-[length:var(--type-body-lg)] font-semibold text-[var(--calico-ink)]">{title}</Title>
      {text && <p className="mt-1 max-w-[var(--form-narrow)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{text}</p>}
      {action && <div className="mt-[var(--space-3)]">{action}</div>}
    </div>
  )
}
