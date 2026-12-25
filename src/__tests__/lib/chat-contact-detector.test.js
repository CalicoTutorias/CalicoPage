/** What the session chat flags as "leaving Calico", and what it must leave alone. */

import { detectContact } from '@/shared/sessions/chat-contact-detector';

describe('detectContact flags', () => {
  it.each([
    ['Mi cel 300 123 4567', ['phone', 'contact']],
    ['3001234567', ['phone']],
    ['+57 (300) 123-4567', ['phone']],
    ['3.0.0.1.2.3.4.5.6.7', ['phone']],
    ['3️⃣0️⃣0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣', ['phone']],
    ['tres cero cero uno dos tres cuatro cinco seis siete', ['phone']],
    ['trescientos doce 45 sesenta 78', ['phone']],
    ['300\u200b123\u200b4567', ['phone']],
    ['escríbeme al WhatsApp', ['whatsapp', 'contact']],
    ['Pásame tu número', ['contact']],
    ['¿me das tu número de celular?', ['contact']],
    ['hablamos por celular', ['contact']],
    ['wa.me/573001234567', ['whatsapp', 'link']],
    ['juan.perez@gmail.com', ['email']],
    ['juan arroba gmail punto com', ['email']],
    ['búscame en insta', ['social']],
    ['t.me/juan', ['social', 'link']],
    ['mira https://bit.ly/abc', ['link']],
    ['págame por Nequi', ['payment']],
    ['la próxima la hacemos por fuera', ['payment']],
  ])('%s', (text, flags) => {
    expect(detectContact(text)).toEqual(flags);
  });

  it.each(['WA', 'wa?', 'w.a', 'wpp', 'wsp', 'wp', 'wapp', 'wasap', 'guasap', 'whats', 'wats', 'W h a t s a p p', 'Whatsapp', 'WhatsAPP', 'wassap'])(
    'every way to write WhatsApp: %s',
    (word) => expect(detectContact(`te hablo por ${word}`)).toContain('whatsapp'),
  );
});

describe('detectContact stays quiet', () => {
  it.each([
    'Espérame 5 minutos',
    'Ya estoy en la llamada',
    'No me abre el link',
    'Hagamos el ejercicio número 3 de la página 214',
    'No entiendo los números complejos',
    '¿Qué es un número primo?',
    'Repasemos el número de oxidación y el número de moles',
    'La membrana celular y la división celular',
    'Nos vemos el 25/12/2026 a las 10:30',
    'El parcial es el 2026-12-25',
    'Cuesta $45.000',
    'uno o dos temas, máximo tres',
    'https://meet.google.com/abc-defg-hij',
    'La transferencia de calor',
    'was that ok? I want to start',
    'listo.me conecto ya',
    '',
  ])('%s', (text) => {
    expect(detectContact(text)).toEqual([]);
  });
});

describe('a number split over several messages', () => {
  it('is flagged on the message that completes it', () => {
    expect(detectContact('123', { previous: ['300'] })).toEqual([]);
    expect(detectContact('4567', { previous: ['300', '123'] })).toEqual(['phone']);
  });

  it('does not join numbers with other words in between', () => {
    expect(detectContact('4567', { previous: ['300', 'página', '12'] })).toEqual([]);
  });
});
