/**
 * Shows the terms or the privacy policy on top of the sign-up form, so nothing
 * typed there is lost.
 *
 * - `title`: name of the document. `content`: the document.
 */

"use client";

import React, { useEffect, useRef } from 'react';
import styles from './TermsModal.module.css';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';
import { useI18n } from '@/lib/i18n';
import { X } from 'lucide-react';

export const TermsModal = ({ isOpen, onClose, title, content }) => {
  const { t } = useI18n();
  const dialogRef = useRef(null);

  // Takes the focus, closes with Escape and gives the focus back to the link that opened it.
  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement;
    dialogRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <PageTitle as="h2">{title}</PageTitle>
          <Button variant="icon" onClick={onClose} aria-label={t('auth.termsModal.close')} type="button">
            <X aria-hidden="true" />
          </Button>
        </div>

        <div className={styles.content}>
          {content}
        </div>

        <div className={styles.footer}>
          <Button onClick={onClose} type="button">
            {t('auth.termsModal.understood')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default TermsModal;
