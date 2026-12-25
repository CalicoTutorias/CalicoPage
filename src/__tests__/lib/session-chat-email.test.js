/** The email of a chat message. */

import { sessionChatEmail } from '@/lib/emails/session-chat';

const base = { senderName: 'Carlos', courseName: 'Física 1', chatLink: 'https://calico.test/sessions/1/detail#chat' };

it('puts the message in the subject, on one line, and escapes it in the body', () => {
  const { subject, htmlContent } = sessionChatEmail({ ...base, message: 'Espérame\n5 <b>minutos</b>' });
  expect(subject).toBe('Carlos: Espérame 5 <b>minutos</b>');
  expect(htmlContent).toContain('5 &lt;b&gt;minutos&lt;/b&gt;');
  expect(htmlContent).not.toContain('<b>minutos');
  expect(htmlContent).toContain(`href="${base.chatLink}"`);
});

it('cuts a long message in the subject only', () => {
  const message = 'a'.repeat(300);
  const { subject, htmlContent } = sessionChatEmail({ ...base, message });
  expect(subject.length).toBeLessThan(100);
  expect(htmlContent).toContain(message);
});

it('without the text it only says that someone wrote', () => {
  expect(sessionChatEmail({ ...base, message: null }).subject).toBe('Carlos te escribió sobre tu tutoría de Física 1');
});

it('is well formed: every table tag is closed', () => {
  const { htmlContent } = sessionChatEmail({ ...base, message: 'hola' });
  for (const tag of ['table', 'tr', 'td', 'p']) {
    expect(htmlContent.match(new RegExp(`<${tag}[ >]`, 'g')).length).toBe(htmlContent.match(new RegExp(`</${tag}>`, 'g')).length);
  }
});
