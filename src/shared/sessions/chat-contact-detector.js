/**
 * Finds in a chat message what people use to leave Calico: a phone number (in
 * digits or spelled out), WhatsApp and its nicknames, an email, another social
 * network, an outside link or a payment on the side.
 *
 * It never blocks. The sender is warned before sending and the admins get an
 * alert, so it prefers a false alarm over a miss; but the chat is about math
 * and chemistry too, so "número de oxidación", "membrana celular" or "45.000"
 * stay quiet. Pure and client-safe.
 */

export const CHAT_FLAGS = Object.freeze({
  PHONE: 'phone',
  WHATSAPP: 'whatsapp',
  EMAIL: 'email',
  SOCIAL: 'social',
  LINK: 'link',
  CONTACT: 'contact',
  PAYMENT: 'payment',
});

/** Digits in a row (separators allowed) that already look like a phone number. */
const PHONE_MIN_DIGITS = 7;

/** Lower case, no accents, plain digits, nothing invisible. */
function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '') // accents, emoji keycaps, zero-width characters
    .toLowerCase();
}

const DIGIT_WORDS = {
  cero: '0', un: '1', uno: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9',
  diez: '10', once: '11', doce: '12', trece: '13', catorce: '14', quince: '15', dieciseis: '16', diecisiete: '17',
  dieciocho: '18', diecinueve: '19', veinte: '20', veintiuno: '21', veintidos: '22', veintitres: '23', veinticuatro: '24',
  veinticinco: '25', veintiseis: '26', veintisiete: '27', veintiocho: '28', veintinueve: '29', treinta: '30',
  cuarenta: '40', cincuenta: '50', sesenta: '60', setenta: '70', ochenta: '80', noventa: '90', cien: '100',
  trescientos: '300',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};
const DIGIT_WORD = new RegExp(`\\b(?:${Object.keys(DIGIT_WORDS).join('|')})\\b`, 'g');

/** Dates are digits with separators too, and are not a phone number. */
const DATE = /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-.]\d{1,2}[-.]\d{4})\b/g;
const DIGIT_RUN = /\d(?:[\s.\-()+_*]{0,3}\d)+/g;

const spelledToDigits = (text) => text.replace(DIGIT_WORD, (word) => DIGIT_WORDS[word]);

function hasPhone(normalized) {
  const runs = spelledToDigits(normalized).replace(DATE, ' x ').match(DIGIT_RUN) ?? [];
  return runs.some((run) => run.replace(/\D/g, '').length >= PHONE_MIN_DIGITS);
}

/** A message that is only (part of) a number: "300 123", "tres cero cero". */
function isNumberPiece(normalized) {
  const digits = spelledToDigits(normalized).replace(/[\s.\-()+_*,y]/g, '');
  return /^\d+$/.test(digits);
}

const WHATSAPP = [
  /\bw\W{0,2}h?\W{0,2}a\W{0,2}t\W{0,2}s/, // whatsapp, whats, wats, w h a t s, w.h.a.t.s
  /\b(?:g|h)?uats/, // guatsapp
  /\b(?:g|h)?ua(?:s|z)+ap+/, // guasap
  /\bwas+ap+/, // wasap, wassap
  /\bw(?:a|p|pp|sp|pss|ap|app|asp|sap|sapp|saps?)\b/, // wa, wp, wpp, wsp, wapp
  /\bw[./]a\b/, // w.a, w/a
];

const EMAIL = [
  /[a-z0-9._%+-]+\s?@\s?[a-z0-9-]+(?:\s?\.\s?[a-z]{2,})+/,
  /\b(?:gmail|hotmail|outlook|yahoo|icloud)\b/,
  /\barroba\b/,
];

const SOCIAL = /\b(?:instagram|insta|ig|telegram|discord|facebook|messenger|tiktok|snapchat)\b/;

const PAYMENT = [
  /\b(?:nequi|daviplata|bancolombia|paypal|bre-?b)\b/,
  /\bpor fuera\b/,
  /\b(?:fuera de|sin) calico\b/,
  /\ben efectivo\b/,
  /\bconsign(?:o|a|ar|as|ame|arte|arme|acion)\b/,
  /\b(?:te|me) transfier(?:o|es|e)\b/,
];

const CONTACT = [
  // "número" on its own, except the ones of a class: "número 3", "número primo", "número de moles".
  /\bnumero\b(?!\s*(?:\d|(?:complej|real|enter|prim|natural|racional|irracional|imaginari|atomic|cuantic|decimal|negativ|positiv|par\b|impar|masic|aleatori|binari|mayor|menor|total|maxim|minim)|de\s+(?!(?:tel|cel|contacto|movil|w))))/,
  /\b(?:num|nro)\b\s*(?:de\s+)?(?:tel|cel)/,
  /\b(?:telefono|telefonos|tel|cel|phone|cellphone)\b/,
  // "celular" as a phone, not "división celular".
  /(?:^|[^\w\s]\s*|\b(?:mi|tu|su|el|al|un|otro|por|de|numero|num|nro|y|o)\s+)celular(?:es)?\b/,
  /\b(?:llamame|escribeme al?|agregame|textme|text me|call me)\b/,
  /\b(?:my|your) (?:cell|number)\b/,
];

const URL = /\bhttps?:\/\/[^\s]+|\bwww\.[^\s]+|\b(?:[a-z0-9-]+\.)+(?:com|co|net|org|io|ly|app|link|gg|edu)\b(?:\/[^\s]*)?|\b[a-z0-9-]+\.me\/[^\s]*/g;
/** The call itself and Calico are not "outside". */
const OWN_HOSTS = ['meet.google.com', 'calico-tutorias.com', 'www.calico-tutorias.com'];

function hostOf(url) {
  return url.replace(/^https?:\/\//, '').split(/[/?#:]/)[0].split('@').pop();
}

const matches = (patterns, text) => patterns.some((pattern) => pattern.test(text));

/**
 * @param {string} text the message
 * @param {{ previous?: string[] }} [options] what the same person just sent,
 *   oldest first: a number split over several messages is still a number
 * @returns {string[]} CHAT_FLAGS found, in a fixed order; empty when none
 */
export function detectContact(text, { previous = [] } = {}) {
  const normalized = normalize(text);
  const emailless = normalized.replace(new RegExp(EMAIL[0], 'g'), ' ');
  const urls = emailless.match(URL) ?? [];
  // A link's digits (an id, a Meet code) are not a phone; wa.me/57300… is WhatsApp anyway.
  const prose = emailless.replace(URL, ' x ');

  let phone = hasPhone(prose);
  if (!phone && isNumberPiece(normalized)) {
    const pieces = [];
    for (const message of [...previous].reverse()) {
      const piece = normalize(message);
      if (!isNumberPiece(piece)) break;
      pieces.unshift(piece);
    }
    phone = pieces.length > 0 && hasPhone([...pieces, normalized].join(' '));
  }

  const found = {
    [CHAT_FLAGS.PHONE]: phone,
    [CHAT_FLAGS.WHATSAPP]: matches(WHATSAPP, emailless),
    [CHAT_FLAGS.EMAIL]: matches(EMAIL, normalized),
    [CHAT_FLAGS.SOCIAL]: SOCIAL.test(emailless) || urls.some((url) => hostOf(url) === 't.me'),
    [CHAT_FLAGS.LINK]: urls.some((url) => !OWN_HOSTS.includes(hostOf(url))),
    [CHAT_FLAGS.CONTACT]: matches(CONTACT, prose),
    [CHAT_FLAGS.PAYMENT]: matches(PAYMENT, prose),
  };
  return Object.values(CHAT_FLAGS).filter((flag) => found[flag]);
}
