/**
 * Emails of the tutor's confirmation of a paid session: subject + HTML sent
 * through Brevo without a dashboard template (email.service →
 * sendTutorConfirmationEmail). The same HTML with Brevo's placeholders lives in
 * docs/emails/session-{tutor,timeout}-*.html, for whoever wants to edit it there.
 *
 *   request   → to the tutor:    "¿puedes darla?", with Confirmar / Denegar
 *   confirmed → to each student: "quedó agendada y confirmada"
 *   declined  → to each student: the tutor cannot, and what to do now
 *   timeoutOptions  → to who booked: the tutor did not answer; up to 3 others can
 *   timeoutNone     → to each student: the same, and nobody else can
 *   timeoutReminder → to who booked: few minutes left to take the only other tutor
 *
 * Same look as src/lib/emails/session-invitation.js: all CSS inline, one column
 * of at most 600px. The tutor's is blue and the student's orange, like their
 * zones of the app. Every value is escaped: names, course and reason come from
 * the database or from a person.
 */

import { escapeHtml } from './session-invitation';

// White on Calico's orange does not reach the contrast of a text: ink does.
const STUDENT = { header: 'background:#ff9505; background-image:linear-gradient(135deg,#fdae1e 0%,#ff9505 100%);', title: '#1f2937', tagline: '#1f2937', cta: '#ff9505', ctaText: '#1f2937', link: '#b45309', soft: '#fff7ed', line: '#ff9505' };
const TUTOR = { header: 'background:#006bb3;', title: '#ffffff', tagline: '#e0f2fe', cta: '#006bb3', ctaText: '#ffffff', link: '#006bb3', soft: '#eff6ff', line: '#006bb3' };

function row(label, value) {
  return `<tr>
                      <td style="padding:6px 12px 6px 0; font-size:13px; color:#64748b; width:92px; vertical-align:top;">${label}</td>
                      <td style="padding:6px 0; font-size:15px; color:#0f172a; font-weight:600; word-break:break-word;">${value}</td>
                    </tr>`;
}

/** The session at a glance: one row per fact, only those with a value. */
function summary(facts) {
  const rows = facts.filter(([, value]) => value).map(([label, value]) => row(label, escapeHtml(value))).join('\n                    ');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; margin:0 0 20px 0;">
                <tr>
                  <td style="padding:14px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                    ${rows}
                    </table>
                  </td>
                </tr>
              </table>`;
}

/** `solid` is the main action; `outline`, declining; `quiet`, another way. Full width: easy to hit on a phone. */
function button({ href, label, look, colors }) {
  const solid = look === 'solid';
  const line = look === 'quiet' ? colors.link : '#b91c1c';
  const cell = solid ? `background-color:${colors.cta};` : `background-color:#ffffff; border:2px solid ${line};`;
  const text = solid ? colors.ctaText : line;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0;">
                <tr>
                  <td align="center" style="border-radius:12px; ${cell}">
                    <a href="${escapeHtml(href)}" target="_blank" style="display:block; padding:14px 20px; font-size:16px; font-weight:700; color:${text}; text-decoration:none; border-radius:12px;">${label}</a>
                  </td>
                </tr>
              </table>`;
}

const paragraph = (html) => `<p style="margin:0 0 16px 0;">${html}</p>`;

function quote({ title, text, colors }) {
  if (!text) return '';
  return `<p style="margin:0 0 20px 0; padding:12px 16px; background-color:${colors.soft}; border-left:4px solid ${colors.line}; border-radius:8px; font-size:15px; color:#334155;">
                <span style="display:block; font-size:12px; color:#64748b; margin-bottom:4px;">${title}</span>
                ${escapeHtml(text)}
              </p>`;
}

/** What cannot be missed: how long there is. `title` and `text` come escaped. */
function callout({ title, text, colors }) {
  return `<p style="margin:0 0 20px 0; padding:14px 16px; background-color:${colors.soft}; border:1px solid ${colors.line}; border-radius:12px; font-size:15px; color:#334155;">
                <strong style="display:block; font-size:17px; color:#0f172a;">${title}</strong>
                ${text}
              </p>`;
}

function layout({ subject, preheader, title, body, footer = '', colors }) {
  return `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f6f8; font-family:'Helvetica Neue', Helvetica, Arial, sans-serif; color:#1f2937;">
  <div style="display:none; max-height:0; overflow:hidden; font-size:1px; line-height:1px; color:#f4f6f8; opacity:0;">
    ${escapeHtml(preheader)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f8;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px; background-color:#ffffff; border-radius:16px; overflow:hidden; box-shadow:0 1px 3px rgba(15,23,42,0.08);">
          <tr>
            <td style="${colors.header} padding:28px 24px; text-align:left;">
              <span style="font-size:26px; font-weight:800; color:${colors.title}; letter-spacing:-0.5px;">Calico</span>
              <span style="display:block; margin-top:4px; font-size:13px; color:${colors.tagline};">Tutorías entre estudiantes</span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 24px 16px 24px; font-size:16px; line-height:1.6; color:#334155;">
              <h1 style="margin:0 0 16px 0; font-size:22px; font-weight:700; line-height:1.3; color:#0f172a;">${title}</h1>
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:0 24px 28px 24px; font-size:13px; line-height:1.6; color:#64748b;">
              ${footer}<p style="margin:0;">Los horarios están en hora de Colombia.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const facts = ({ sessionType, courseName, date, time, modality }, person) => [
  ['Tipo', sessionType], ['Materia', courseName], person, ['Fecha', date], ['Hora', time], ['Modalidad', modality],
];

function requestEmail(p) {
  const subject = `Confirma tu tutoría de ${p.courseName} con ${p.studentName}`;
  return {
    subject,
    htmlContent: layout({
      subject,
      colors: TUTOR,
      preheader: `${p.timeToAnswer ? `Tienes ${p.timeToAnswer} para responder. ` : ''}${p.date}, ${p.time}`,
      title: `¿Puedes darle esta tutoría a ${escapeHtml(p.studentName)}?`,
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: <strong>${escapeHtml(p.studentName)}</strong> ya reservó y pagó esta tutoría contigo. <strong>No queda confirmada hasta que respondas.</strong>`)}
              ${p.timeToAnswer ? callout({
    title: `Tienes ${escapeHtml(p.timeToAnswer)} para confirmar o denegar`,
    text: `El límite es el ${escapeHtml(p.respondBy)} (hora de Colombia). Esto se hace para que el estudiante pueda reagendar la tutoría.`,
    colors: TUTOR,
  }) : ''}
              ${summary(facts(p, ['Estudiante', p.studentName]))}
              ${quote({ title: 'Lo que quiere ver', text: p.topics, colors: TUTOR })}
              ${button({ href: p.confirmLink, label: 'Confirmar tutoría', look: 'solid', colors: TUTOR })}
              ${button({ href: p.declineLink, label: 'Denegar tutoría', look: 'outline', colors: TUTOR })}`,
      footer: `<p style="margin:0 0 8px 0;">Cada botón abre una página de Calico donde confirmas tu respuesta. Nada cambia hasta que lo hagas ahí.</p>
              <p style="margin:0 0 8px 0;">Este enlace es solo para ti: no reenvíes este correo.</p>
              `,
    }),
  };
}

function confirmedEmail(p) {
  const subject = `Confirmada: tu tutoría de ${p.courseName} con ${p.tutorName}`;
  return {
    subject,
    htmlContent: layout({
      subject,
      colors: STUDENT,
      preheader: `Quedó agendada para el ${p.date}, ${p.time}.`,
      title: 'Tu tutoría está agendada y confirmada',
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: <strong>${escapeHtml(p.tutorName)}</strong> confirmó tu tutoría. No tienes que hacer nada más.`)}
              ${summary(facts(p, ['Tutor', p.tutorName]))}
              ${p.meetLink ? button({ href: p.meetLink, label: 'Entrar a la reunión', look: 'solid', colors: STUDENT }) : paragraph('El enlace de la reunión aparecerá en tu tutoría dentro de Calico.')}
              ${paragraph(`<a href="${escapeHtml(p.sessionLink)}" style="color:${STUDENT.link}; font-weight:700;">Ver mi tutoría en Calico</a>`)}`,
    }),
  };
}

function alternativesBlock({ alternatives, date, time }) {
  const items = alternatives.map(({ name, detail }) => `<tr>
                  <td style="padding:12px 18px; border-top:1px solid #e2e8f0;">
                    <span style="display:block; font-size:15px; font-weight:700; color:#0f172a;">${escapeHtml(name)}</span>
                    <span style="display:block; font-size:13px; color:#64748b;">${escapeHtml(detail)}</span>
                  </td>
                </tr>`).join('\n                ');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0; border-radius:12px; margin:0 0 20px 0;">
                <tr>
                  <td style="padding:14px 18px; font-size:15px; line-height:1.5; color:#0f172a;"><strong>${alternatives.length === 1 ? 'Este tutor puede' : 'Estos tutores pueden'} a la misma hora</strong><br><span style="font-size:13px; color:#64748b;">${escapeHtml(date)}, ${escapeHtml(time)}</span></td>
                </tr>
                ${items}
              </table>`;
}

function declinedEmail(p) {
  const subject = `${p.tutorName} no puede darte la tutoría de ${p.courseName}: reagéndala`;
  const hasOptions = p.alternatives.length > 0;
  const options = hasOptions
    ? alternativesBlock(p)
    : paragraph(p.canAct
      ? '<strong>A esa hora no hay otro tutor disponible para esta materia.</strong> Entra a Calico y reagenda tu tutoría en otro horario.'
      : '<strong>A esa hora no hay otro tutor disponible para esta materia.</strong>');
  return {
    subject,
    htmlContent: layout({
      subject,
      colors: STUDENT,
      preheader: hasOptions ? 'Hay otros tutores disponibles a la misma hora.' : 'Reagenda tu tutoría en otro horario.',
      title: 'Tu tutor no puede darte esta tutoría',
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: lo sentimos. <strong>${escapeHtml(p.tutorName)}</strong> no puede dar esta tutoría, así que no se va a dictar en este horario.`)}
              ${summary(facts(p, ['Tutor', p.tutorName]))}
              ${quote({ title: `Mensaje de ${escapeHtml(p.tutorName)}`, text: p.reason, colors: STUDENT })}
              ${options}
              ${p.money ? paragraph(escapeHtml(p.money)) : ''}
              ${button({ href: p.actionLink, label: p.canAct ? 'Reagendar tutoría' : 'Ver tutoría', look: 'solid', colors: STUDENT })}`,
    }),
  };
}

const rebookButton = (p, label = 'Reagendar tutoría') => button({ href: p.actionLink, label, look: 'solid', colors: STUDENT });
const money = (p) => (p.money ? paragraph(escapeHtml(p.money)) : '');

function timeoutOptionsEmail(p) {
  const subject = `Reagenda tu tutoría de ${p.courseName}: ${p.tutorName} no respondió`;
  const one = p.alternatives.length === 1;
  return {
    subject,
    htmlContent: layout({
      subject,
      colors: STUDENT,
      preheader: `Hasta el ${p.limit} puedes elegir ${one ? 'otro tutor' : 'entre otros tutores'} a la misma hora.`,
      title: 'Tu tutor no respondió a tiempo, pero puedes mantener tu hora',
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: lo sentimos. <strong>${escapeHtml(p.tutorName)}</strong> no confirmó tu tutoría, así que ya no la dará en este horario. Tú decides cómo seguir.`)}
              ${callout({
    title: `Tienes hasta el ${escapeHtml(p.limit)}`,
    text: 'Es el límite para tomar esta misma hora con otro tutor. Después podrás reagendar en otro horario.',
    colors: STUDENT,
  })}
              ${alternativesBlock(p)}
              ${summary(facts(p, ['Tutor', p.tutorName]))}
              ${paragraph(`También puedes elegir otro horario con ${escapeHtml(p.tutorName)}.`)}
              ${money(p)}
              ${rebookButton(p)}`,
    }),
  };
}

function timeoutNoneEmail(p) {
  const subject = `Reagenda tu tutoría de ${p.courseName}: ${p.tutorName} no respondió`;
  const act = p.canAct;
  return {
    subject: act ? subject : `Tu tutoría de ${p.courseName} no se dará en este horario`,
    htmlContent: layout({
      subject,
      colors: STUDENT,
      preheader: act ? 'Elige otro horario o escríbele a Calico: te ayudamos.' : 'El tutor no la confirmó.',
      title: 'Tu tutor no respondió a tiempo',
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: lo sentimos. <strong>${escapeHtml(p.tutorName)}</strong> no confirmó esta tutoría, así que no se dará en este horario.`)}
              ${summary(facts(p, ['Tutor', p.tutorName]))}
              ${act ? paragraph('<strong>Ya no hay otro tutor que alcance a darla a esa hora.</strong> Reagéndala en otro horario o escríbele a Calico y te ayudamos a encontrar tutor.') : ''}
              ${money(p)}
              ${rebookButton(p, act ? 'Reagendar en otro horario' : 'Ver tutoría')}
              ${act ? button({ href: p.whatsappLink, label: 'Escribirle a Calico por WhatsApp', look: 'quiet', colors: STUDENT }) : ''}`,
    }),
  };
}

function timeoutReminderEmail(p) {
  const [tutor] = p.alternatives;
  const subject = `Quedan ${p.minutesLeft} minutos para tomar tu tutoría de ${p.courseName} con ${tutor.name}`;
  return {
    subject,
    htmlContent: layout({
      subject,
      colors: STUDENT,
      preheader: `Hasta el ${p.limit} puedes tomar la misma hora.`,
      title: `Quedan ${p.minutesLeft} minutos para mantener tu hora`,
      body: `${paragraph(`Hola ${escapeHtml(p.recipientName)}: todavía no has reagendado tu tutoría de <strong>${escapeHtml(p.courseName)}</strong>. Solo un tutor puede a la misma hora.`)}
              ${callout({
    title: `Tienes hasta el ${escapeHtml(p.limit)}`,
    text: 'Después tendrás que elegir otro horario.',
    colors: STUDENT,
  })}
              ${alternativesBlock(p)}
              ${money(p)}
              ${rebookButton(p)}`,
    }),
  };
}

const BUILDERS = {
  request: requestEmail,
  confirmed: confirmedEmail,
  declined: declinedEmail,
  timeoutOptions: timeoutOptionsEmail,
  timeoutNone: timeoutNoneEmail,
  timeoutReminder: timeoutReminderEmail,
};

/**
 * @param {'request'|'confirmed'|'declined'|'timeoutOptions'|'timeoutNone'|'timeoutReminder'} kind
 * @param {object} params texts ready to show: `recipientName`, `studentName`,
 *   `tutorName`, `sessionType`, `courseName`, `date`, `time`, `modality`, plus
 *   - request: `topics`, `timeToAnswer` ("2 horas"; empty: no limit), `respondBy`, `confirmLink`, `declineLink`
 *   - confirmed: `meetLink`, `sessionLink`
 *   - declined: `reason`, `alternatives` ([{ name, detail }]), `money` (what
 *     happens with what was paid), `canAct` (false for a guest of a group, who
 *     did not book), `actionLink`
 *   - timeoutOptions: `alternatives`, `limit` (until when the time can be taken), `money`, `actionLink`
 *   - timeoutNone: `money`, `canAct`, `actionLink`, `whatsappLink`
 *   - timeoutReminder: `alternatives` (only one), `limit`, `minutesLeft`, `money`, `actionLink`
 * @returns {{ subject: string, htmlContent: string }}
 */
export function tutorConfirmationEmail(kind, params) {
  return BUILDERS[kind](params);
}
