'use client';

import { MessageCircle } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { SUPPORT_CONFIG, buildMailtoLink, buildWhatsAppLink } from '../SupportFAB/supportConfig';

/** "Si quieres que analicemos tu caso, escríbenos": opens WhatsApp (or an email) naming the session. */
export default function ContactCalicoLink({ sessionId }) {
  const { t } = useI18n();
  const { whatsappNumber, email } = SUPPORT_CONFIG.contact;
  const text = t('noShow.contact.message', { id: String(sessionId || '').slice(0, 8) });
  const href = buildWhatsAppLink(whatsappNumber, text) || buildMailtoLink(email, text);
  if (!href) return null;
  return (
    <p className="text-sm text-gray-600">
      {t('noShow.contact.lead')}{' '}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-semibold text-[var(--calico-info-text)] hover:underline"
      >
        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
        {t('noShow.contact.cta')}
      </a>
    </p>
  );
}
