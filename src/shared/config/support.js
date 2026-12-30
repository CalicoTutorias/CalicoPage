/** Calico's WhatsApp: the same number in the app and in the emails. */

/** Digits only, with country code. */
export const CALICO_WHATSAPP_NUMBER = (process.env.NEXT_PUBLIC_CALICO_WHATSAPP_NUMBER || '').replace(/\D/g, '') || '573102906071';

/** "+57 310 290 6071"; a number that is not a Colombian mobile goes without spaces. */
export const CALICO_WHATSAPP_LABEL = `+${CALICO_WHATSAPP_NUMBER.replace(/^(57)(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3 $4')}`;

export function buildWhatsAppLink(number, prefilledText = '') {
  if (!number) return '';
  const digits = String(number).replace(/\D/g, '');
  const text = prefilledText ? `?text=${encodeURIComponent(prefilledText)}` : '';
  return `https://wa.me/${digits}${text}`;
}
