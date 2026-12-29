'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], summary, [tabindex="0"]';

/**
 * A window over the page. Escape, the X and a click outside ask to close
 * (`onClose`); the focus stays inside and goes back where it was. It is drawn
 * outside its zone, so `tone` says whose colours it takes.
 */
export function Dialog({ title, onClose, footer, tone = 'student', children }) {
  const { t } = useI18n();
  const titleId = useId();
  const boxRef = useRef(null);

  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    boxRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      const items = [...boxRef.current.querySelectorAll(FOCUSABLE)];
      const edge = event.shiftKey ? items[0] : items.at(-1);
      const outside = !boxRef.current.contains(document.activeElement);
      if (!outside && document.activeElement !== edge && !(event.shiftKey && document.activeElement === boxRef.current)) return;
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0])?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      data-tone={tone}
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--modal-backdrop)] p-[var(--space-3)]"
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-[var(--form-narrow)] flex-col overflow-hidden rounded-[var(--modal-radius)] bg-[var(--card)] text-[var(--calico-ink)] shadow-[var(--elev-modal)] outline-none"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 px-[var(--space-4)] pb-[var(--space-1)] pt-[var(--space-3)]">
          <h2 id={titleId} className="text-[length:var(--type-body-lg)] font-bold">{title}</h2>
          <Button type="button" variant="icon" className="-mr-2" aria-label={t('common.close')} onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-[var(--space-4)] pb-[var(--space-4)]">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--calico-slate-200)] px-[var(--space-4)] py-[var(--space-2)]">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
