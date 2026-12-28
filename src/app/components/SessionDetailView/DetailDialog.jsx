'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * The window that shows a session detail over a list. A click outside or
 * Escape closes it (`escapeCloses`: not while another window is on top of it),
 * and closing gives the focus back to where it was.
 */
export default function DetailDialog({ onClose, escapeCloses = true, children }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const before = document.activeElement;
    dialogRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    if (!escapeCloses) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [escapeCloses, onClose]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--modal-backdrop)] p-4 backdrop-blur-[4px]"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-y-auto rounded-2xl bg-[var(--card)] shadow-xl outline-none [&>*]:shrink-0 [&>*]:self-center [&>[data-tone]]:w-full [&>[data-tone]]:self-stretch"
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
