/**
 * "X te escribió": a message in the chat of a session, sent through Brevo
 * without a dashboard template (email.service → sendSessionChatEmail).
 *
 * The message goes in the subject, so "Espérame 5 minutos" is read on the
 * phone's lock screen without opening anything. Same look as
 * src/lib/emails/session-reschedule.js; every value is escaped.
 */

import { escapeHtml } from './session-invitation';

const SUBJECT_MESSAGE_MAX = 80;

/** One line, short enough for a subject. */
function forSubject(message) {
  const line = message.replace(/\s+/g, ' ').trim();
  return line.length > SUBJECT_MESSAGE_MAX ? `${line.slice(0, SUBJECT_MESSAGE_MAX).trimEnd()}…` : line;
}

/**
 * @param {{ senderName: string, courseName: string, message: string|null, chatLink: string }} params
 *   `message` null: the email says there is a message, not what it says.
 * @returns {{ subject: string, htmlContent: string }}
 */
export function sessionChatEmail({ senderName, courseName, message = null, chatLink }) {
  const sender = senderName || 'La otra persona';
  const course = courseName || 'Calico';
  const link = escapeHtml(chatLink);
  const subject = message
    ? `${sender}: ${forSubject(message)}`
    : `${sender} te escribió sobre tu tutoría de ${course}`;
  const quote = message
    ? `<p style="margin:0 0 16px 0; padding:12px 16px; background-color:#fff7ed; border-left:4px solid #ff9505; border-radius:8px; font-size:16px; color:#0f172a; white-space:pre-line;">${escapeHtml(message)}</p>`
    : '';

  const htmlContent = `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f6f8; font-family:'Helvetica Neue', Helvetica, Arial, sans-serif; color:#1f2937;">
  <div style="display:none; max-height:0; overflow:hidden; font-size:1px; line-height:1px; color:#f4f6f8; opacity:0;">
    Responde en el chat de tu tutoría de ${escapeHtml(course)}.
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f8;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px; background-color:#ffffff; border-radius:16px; overflow:hidden; box-shadow:0 1px 3px rgba(15,23,42,0.08);">
          <tr>
            <td style="background:#ff9505; background-image:linear-gradient(135deg,#fdae1e 0%,#ff9505 100%); padding:28px 32px; text-align:left;">
              <span style="font-size:26px; font-weight:800; color:#ffffff; letter-spacing:-0.5px;">Calico</span>
              <span style="display:block; margin-top:4px; font-size:13px; color:#fff7ed;">Tutorías entre estudiantes</span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px 32px; font-size:16px; line-height:1.6; color:#334155;">
              <p style="margin:0 0 16px 0; font-size:20px; font-weight:700; line-height:1.35; color:#0f172a;">
                ${escapeHtml(sender)} te escribió
              </p>
              ${quote}
              <p style="margin:0 0 8px 0;">
                Es sobre tu tutoría de <strong>${escapeHtml(course)}</strong>. Puede que haya más mensajes en el chat.
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:16px 32px 24px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="border-radius:12px; background-color:#ff9505;">
                    <a href="${link}" target="_blank" style="display:inline-block; padding:14px 28px; font-size:16px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:12px;">
                      Abrir el chat
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 28px 32px; font-size:13px; line-height:1.6; color:#64748b;">
              <p style="margin:0 0 8px 0;">Responde desde el chat: las respuestas a este correo no le llegan a la otra persona.</p>
              <p style="margin:0; word-break:break-all;">
                Si el botón no funciona, copia y pega este enlace en tu navegador:<br>
                <a href="${link}" style="color:#b45309;">${link}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, htmlContent };
}
