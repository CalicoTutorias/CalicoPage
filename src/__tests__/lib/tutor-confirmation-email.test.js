/** Emails and signed link of the tutor's confirmation. */
import jwt from 'jsonwebtoken';
import { tutorConfirmationEmail } from '@/lib/emails/tutor-confirmation';
import { readSessionResponseToken, signSessionResponseToken } from '@/lib/auth/session-response-token';

const facts = {
  recipientName: 'Ana', tutorName: 'Carlos', studentName: 'Laura', sessionType: 'Individual', courseName: 'Cálculo',
  date: 'miércoles, 10 de febrero de 2027', time: '10:00 a. m. – 11:00 a. m.', modality: 'Virtual',
};
const html = (kind, extra) => tutorConfirmationEmail(kind, { ...facts, ...extra }).htmlContent;

describe('emails', () => {
  it('request: the whole session and one link for each answer', () => {
    const text = html('request', { topics: 'Integrales', confirmLink: 'https://x.co/r/t?respuesta=confirmar', declineLink: 'https://x.co/r/t?respuesta=denegar' });
    for (const part of ['Individual', 'Cálculo', 'Laura', '10 de febrero', '10:00', 'Virtual', 'Integrales', 'respuesta=confirmar', 'respuesta=denegar', 'Confirmar', 'Denegar']) {
      expect(text).toContain(part);
    }
  });

  it('declined: lists who can at the same time, or says to choose another time', () => {
    const base = { reason: 'Tengo un parcial', canAct: true, actionLink: 'https://x.co/reagendar', money: 'Tu pago sigue a salvo.' };
    const some = html('declined', { ...base, alternatives: [{ name: 'Diana', detail: 'Mismo precio' }] });
    expect(some).toContain('Diana');
    expect(some).toContain('Mismo precio');
    const none = html('declined', { ...base, alternatives: [] });
    expect(none).not.toContain('Diana');
    expect(none).toMatch(/otro horario/);
    expect(none).toContain('https://x.co/reagendar');
  });

  it('request: how long there is and why', () => {
    const links = { confirmLink: 'https://x.co', declineLink: 'https://x.co' };
    const text = html('request', { ...links, timeToAnswer: '2 horas', respondBy: 'miércoles, 10 de febrero, 4:30 p. m.' });
    expect(text).toContain('Tienes 2 horas para confirmar o denegar');
    expect(text).toContain('4:30 p. m.');
    expect(text).toContain('Esto se hace para que el estudiante pueda reagendar la tutoría');
    expect(html('request', links)).not.toContain('Tienes');
  });

  it('not answered: who can and until when; nobody: another time or WhatsApp; a guest cannot act', () => {
    const base = { money: 'Tu pago sigue a salvo.', actionLink: 'https://x.co/reagendar', limit: 'jueves, 11 de febrero, 11:00 a. m.' };
    const some = html('timeoutOptions', { ...base, alternatives: [{ name: 'Diana', detail: 'Mismo precio' }, { name: 'Elena', detail: '$ 45.000' }] });
    for (const part of ['Diana', 'Elena', '11:00 a. m.', 'https://x.co/reagendar', 'Estos tutores pueden']) expect(some).toContain(part);

    const none = html('timeoutNone', { ...base, canAct: true, whatsappLink: 'https://wa.me/57300?text=Hola' });
    expect(none).toContain('Reagendar en otro horario');
    expect(none).toContain('https://wa.me/57300?text=Hola');
    expect(html('timeoutNone', { ...base, canAct: false, whatsappLink: 'https://wa.me/57300' })).not.toContain('wa.me');
  });

  it('reminder: the minutes and the only tutor', () => {
    const { subject, htmlContent } = tutorConfirmationEmail('timeoutReminder', {
      ...facts, alternatives: [{ name: 'Diana', detail: 'Mismo precio' }], limit: 'jueves, 11:00 a. m.', minutesLeft: 18, actionLink: 'https://x.co',
    });
    expect(subject).toContain('18 minutos');
    expect(htmlContent).toContain('Este tutor puede');
  });

  it('escapes what people write', () => {
    expect(html('declined', { reason: '<script>x</script>', alternatives: [], canAct: true, actionLink: 'https://x.co' })).not.toContain('<script>');
  });
});

describe('signed link', () => {
  process.env.JWT_SECRET = 'test-secret';
  const inAnHour = new Date(Date.now() + 3_600_000);

  it('names the session and its tutor, and tells when it expired', () => {
    expect(readSessionResponseToken(signSessionResponseToken({ sessionId: 's', tutorId: 't', expiresAt: inAnHour }))).toEqual({ sessionId: 's', tutorId: 't', expired: false });
    expect(readSessionResponseToken(signSessionResponseToken({ sessionId: 's', tutorId: 't', expiresAt: new Date(Date.now() - 60_000) }))).toMatchObject({ expired: true });
  });

  it('refuses a changed token and a login token', () => {
    const token = signSessionResponseToken({ sessionId: 's', tutorId: 't', expiresAt: inAnHour });
    expect(readSessionResponseToken(`${token.slice(0, -3)}abc`)).toBeNull();
    expect(readSessionResponseToken(jwt.sign({ sub: 't', sessionId: 's' }, process.env.JWT_SECRET))).toBeNull();
    expect(readSessionResponseToken('nope')).toBeNull();
  });
});
