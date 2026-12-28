import { cn } from '@/lib/utils';

/** One part of the profile. Without a visible `title` it needs an `aria-label`. */
export default function ProfileSection({ id, title, className, children, ...props }) {
  return (
    <section
      aria-labelledby={title ? `${id}-title` : undefined}
      className={cn(
        'min-w-0 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]',
        className,
      )}
      {...props}
    >
      {title && (
        <h2 id={`${id}-title`} className="mb-[var(--space-3)] text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}
