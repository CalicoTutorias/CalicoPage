'use client';

import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

/** Window of the profile forms. Mount it to open it; Escape and the X close it. */
export default function ProfileModal({ title, onClose, children }) {
  const { t } = useI18n();
  const uid = useId();
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--modal-backdrop)] p-[var(--space-2)]">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={uid}
        tabIndex={-1}
        className="max-h-full w-full max-w-md overflow-y-auto rounded-[var(--modal-radius)] bg-[var(--card)] p-[var(--space-4)] shadow-[var(--elev-modal)] outline-none"
      >
        <div className="mb-[var(--space-3)] flex items-center justify-between gap-3">
          <h2 id={uid} className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{title}</h2>
          <Button variant="icon" size="sm" aria-label={t('common.close')} onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

const FIELD = 'w-full min-w-0 rounded-[var(--control-radius)] border border-[var(--calico-slate-300)] bg-[var(--card)] px-3 py-2.5 text-[length:var(--type-body)] text-[var(--calico-ink)] outline-none placeholder:text-[var(--calico-body-muted)] focus-visible:border-[var(--role-line)] focus-visible:ring-2 focus-visible:ring-[var(--role-text)]';

/** A labeled field. `as` is 'input', 'textarea' or 'select'; `trailing` goes inside, on the right. */
export function Field({ label, hint, trailing, as: Tag = 'input', className = '', ...props }) {
  const uid = useId();
  return (
    <div>
      <label htmlFor={uid} className="mb-1 block text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)]">{label}</label>
      <div className="relative">
        <Tag
          id={uid}
          aria-describedby={hint ? `${uid}-hint` : undefined}
          className={`${FIELD} ${trailing ? 'pr-12' : ''} ${className}`}
          {...props}
        />
        {trailing && <span className="absolute inset-y-0 right-1 flex items-center">{trailing}</span>}
      </div>
      {hint && <p id={`${uid}-hint`} className="mt-1 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{hint}</p>}
    </div>
  );
}
