'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], summary, [tabindex="0"]';

const SHAPES = {
  center: {
    place: 'items-center justify-center p-[var(--space-3)]',
    box: 'max-h-[90dvh] max-w-[var(--form-narrow)] rounded-[var(--modal-radius)]',
  },
  // Beside the page on a computer, the whole screen on a phone.
  side: { place: 'justify-end', box: 'h-dvh sm:max-w-[var(--form-default)]' },
};

/**
 * The windows of Disponibilidad. Escape, the X and a click outside ask to
 * close (`onClose`); the focus stays inside and goes back where it was.
 */
export default function Dialog({ title, shape = 'center', onClose, footer, children }) {
  const { t } = useI18n();
  const titleId = useId();
  const boxRef = useRef(null);
  const { place, box } = SHAPES[shape];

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
      data-tone="tutor"
      className={cn('fixed inset-0 z-[var(--z-modal)] flex bg-[var(--modal-backdrop)]', place)}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn('flex w-full flex-col overflow-hidden bg-[var(--card)] text-[var(--calico-ink)] shadow-[var(--elev-modal)] outline-none', box)}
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
