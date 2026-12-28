import { cn } from '@/lib/utils';

/** One part of the profile. `action` goes beside the title. Without a `title` it needs an aria label. */
export default function ProfileSection({ id, title, action, className, children, ...props }) {
  return (
    <section
      id={id}
      aria-labelledby={title ? `${id}-title` : undefined}
      className={cn(
        'min-w-0 scroll-mt-28 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]',
        className,
      )}
      {...props}
    >
      {title && (
        <div className="mb-[var(--space-3)] flex flex-wrap items-center justify-between gap-x-4">
          <h2 id={`${id}-title`} className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
