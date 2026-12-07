'use client';

import { forwardRef } from 'react';
import {
  Atom, BookOpen, ChartLine, Clock, Code, Database, FlaskConical, GitBranch, ListOrdered,
  MapPin, Network, Route, Scale, Sigma, Table, Video,
} from 'lucide-react';
import { MAX_DATE_CARDS, REPASOS_URL_TEXT, earlyBirdLine } from '@/shared/marketing/announcement';
import './fonts.css';
import s from './AnnouncementCanvas.module.css';

const ICON_COMPONENTS = {
  grafo: Network,
  arbol: GitBranch,
  lista: ListOrdered,
  codigo: Code,
  datos: Database,
  tabla: Table,
  formula: Sigma,
  grafica: ChartLine,
  quimica: FlaskConical,
  atomo: Atom,
  balanza: Scale,
  ruta: Route,
  libro: BookOpen,
  reloj: Clock,
};

const HILO_PATH = 'M20 0 C 36 60, 4 110, 20 170 S 36 280, 20 340 S 4 440, 20 500';
const pad = (n) => String(n).padStart(2, '0');

function DateCards({ days }) {
  // Up to 3 cards; a longer repaso shows the first two and "+N días".
  const shown = days.length > MAX_DATE_CARDS ? days.slice(0, MAX_DATE_CARDS - 1) : days;
  const rest = days.length - shown.length;
  return (
    <>
      {shown.map((d) => (
        <div key={d.iso} className={s.dia}>
          <span>{d.weekday}</span><b>{d.day}</b><small>{d.month}</small>
        </div>
      ))}
      {rest > 0 && (
        <div className={s.dia}>
          <span>Y MÁS</span><b>+{rest}</b><small>{rest === 1 ? 'día' : 'días'}</small>
        </div>
      )}
    </>
  );
}

/**
 * The announcement itself, at its real size (1080×1350). Everything visible
 * comes from props, so the editor and the exported PNG are the same DOM.
 * Elements marked data-ajuste are checked for overflow before publishing.
 */
const AnnouncementCanvas = forwardRef(function AnnouncementCanvas(
  { facts, copy, pose, qr, qrDataUrl, alt },
  ref,
) {
  const temas = copy.temas.filter((t) => t.titulo.trim());
  const ModalidadIcon = facts.modality === 'InPerson' ? MapPin : Video;

  return (
    <section ref={ref} className={`${s.lienzo} ${qr ? s.conQr : ''}`} aria-label={alt} data-canvas>
      <div className={s.contenido} data-contenido>

        <div className={s.grupo}>
          <div className={s.cabeza}>
            <p className={s.eyebrow} data-ajuste>{copy.eyebrow}</p>
            <div className={s.marca}>
              {/* eslint-disable-next-line @next/next/no-img-element -- exported as pixels, no next/image */}
              <img className={s.logo} src="/marca/logo/calico-logo-principal.png" alt="Calico" />
              <span className={s.web}>calico-tutorias.com</span>
            </div>
          </div>
          <h1 className={s.titular} data-ajuste data-choque="titular">
            Repaso de<br /><span className={s.acento}>{copy.acento}</span>
          </h1>
        </div>

        {facts.earlyBird && (
          <div className={s.sello} data-choque="sello">
            <b>{facts.earlyBird.percent}%</b>
            <span>de descuento</span>
            <small>{earlyBirdLine(facts.earlyBird.slots)}</small>
          </div>
        )}

        <div className={s.fechas}>
          <DateCards days={facts.days} />
          <div className={s.fechasTxt} data-choque="fechas">
            <strong data-ajuste>{copy.horasTexto}</strong>
            <p data-ajuste><Clock strokeWidth={1.6} aria-hidden="true" />{copy.horaTexto}</p>
            <p data-ajuste><ModalidadIcon strokeWidth={1.6} aria-hidden="true" />{copy.modalidadTexto}</p>
          </div>
        </div>

        {qr ? (
          <div className={s.medio}>
            <div className={s.qr}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {qrDataUrl && <img src={qrDataUrl} alt={`Código QR a ${REPASOS_URL_TEXT}`} data-qr />}
            </div>
            <div className={s.temasQr}>
              <p className={s.temasEti}>Lo que repasamos</p>
              <svg className={s.hilo} viewBox="0 0 40 500" preserveAspectRatio="none" aria-hidden="true">
                <path d={HILO_PATH} />
              </svg>
              {temas.map((t, i) => (
                <div key={i} className={s.temaQr}>
                  <span className={s.num}>{pad(i + 1)}</span>
                  <h3>{t.titulo}</h3>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={s.temas}>
            <p className={s.temasEti}>Lo que repasamos</p>
            <div className={s.temasLista}>
              <svg className={s.hilo} viewBox="0 0 40 500" preserveAspectRatio="none" aria-hidden="true">
                <path d={HILO_PATH} />
              </svg>
              {temas.map((t, i) => {
                const Icon = ICON_COMPONENTS[t.icono] ?? BookOpen;
                return (
                  <div key={i} className={s.tema}>
                    <span className={s.num}>{pad(i + 1)}</span>
                    <div style={{ minWidth: 0 }}>
                      <h3 data-ajuste>{t.titulo}</h3>
                      {t.detalle && <p data-ajuste>{t.detalle}</p>}
                    </div>
                    <span className={s.icono}><Icon strokeWidth={1.6} aria-hidden="true" /></span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className={s.cierre}>
          <div className={s.gatoCard} data-card>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/marca/mascota/${pose}.png`} alt="El gato de Calico" />
            <div style={{ minWidth: 0 }}>
              <strong>Tipo parcial</strong>
              <p data-ajuste-alto>{copy.tipoParcial}</p>
            </div>
          </div>
          <div className={s.accion}>
            <strong>{qr ? 'Escanea e inscríbete' : 'Inscríbete'}</strong>
            <span className={s.web}>{REPASOS_URL_TEXT}</span>
          </div>
        </div>

      </div>
    </section>
  );
});

export default AnnouncementCanvas;

/**
 * Layout problems of a rendered canvas (Spanish, for the editor): text cut
 * off, content taller than the canvas, or the discount seal over the text.
 * The replacement for the overflow checks of content-creator's export.
 */
export function canvasProblems(node) {
  if (!node) return [];
  const problems = [];
  const cut = [...node.querySelectorAll('[data-ajuste]')]
    .some((el) => el.scrollWidth > el.clientWidth + 1);
  if (cut) problems.push('Hay un texto cortado: acórtalo hasta que se vea completo');
  const tall = [...node.querySelectorAll('[data-ajuste-alto]')]
    .some((el) => el.getBoundingClientRect().bottom > el.closest('[data-card]').getBoundingClientRect().bottom);
  const contenido = node.querySelector('[data-contenido]');
  if (tall || (contenido && contenido.scrollHeight > contenido.clientHeight + 1)) {
    problems.push('El contenido no cabe en la imagen: acorta los temas o la línea "Tipo parcial"');
  }
  const sello = node.querySelector('[data-choque="sello"]');
  if (sello) {
    const a = sello.getBoundingClientRect();
    const overlaps = [...node.querySelectorAll('[data-choque="titular"], [data-choque="fechas"] [data-ajuste]')].some((el) => {
      const r = el.getBoundingClientRect();
      // Text width, not the box: a short line next to the seal is fine.
      const range = document.createRange();
      range.selectNodeContents(el);
      const t = range.getBoundingClientRect();
      const right = Math.min(r.right, t.right);
      return right > a.left + 8 && t.bottom > a.top + 8 && t.top < a.bottom - 8;
    });
    if (overlaps) problems.push('El sello del descuento tapa un texto: acorta la línea de horas, la hora o la modalidad');
  }
  return problems;
}
