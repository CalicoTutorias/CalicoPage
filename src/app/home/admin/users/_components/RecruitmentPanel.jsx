'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Megaphone, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import { toCsv } from '@/shared/utils/csv';
import routes from '@/routes';
import { COURSE_RECRUIT_COOLDOWN_DAYS } from '@/shared/config/availability';
import {
  CHIP, ERROR_BOX, INK, MUTED, SUCCESS_BOX, TABLE_WRAP, TD, TH, TONE, TR,
} from '../../eventos/_components/ui';
import CourseNotifySubscriptions from './CourseNotifySubscriptions';
import ConfirmDialog from '../../eventos/_components/ConfirmDialog';

const NS = 'admin.tutors.recruitment';

/**
 * Estado de oferta de una materia con estudiantes esperando:
 *   - needsTutor:     nadie la ofrece → reclutar
 *   - noAvailability: hay tutores aprobados, pero ninguno visible → falta
 *                     disponibilidad (recordatorio), no reclutar
 *   - covered:        algún tutor visible (el aviso ya debió salir)
 */
export function supplyState(row) {
  if (!row.needsTutor) return 'covered';
  return row.approvedTutors > 0 ? 'noAvailability' : 'needsTutor';
}

const STATE_TONE = { needsTutor: TONE.danger, noAvailability: TONE.warning, covered: TONE.success };

/** Clave i18n en singular o plural según `count`. */
const plural = (key, count) => `${key}_${count === 1 ? 'one' : 'other'}`;

/** Mensaje de error del aviso a tutores según la respuesta de la API. */
function recruitErrorKey(res) {
  if (res.status === 503) return `${NS}.recruit.errorTemplate`;
  if (res.error === 'NO_WAITING_STUDENTS') return `${NS}.recruit.errorNoWaiting`;
  if (res.error === 'COURSE_HAS_TUTOR') return `${NS}.recruit.errorCovered`;
  if (res.status === 429) return `${NS}.recruit.errorRateLimit`;
  return `${NS}.recruit.error`;
}

function downloadCsv(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Tutores → Reclutamiento: qué materias necesitan tutor, de revisión diaria
 * (docs/admin/ADMIN-REORG-FUNCTIONAL.md §4.1.1). Debajo, el detalle de cada
 * suscripción «Avísame».
 */
export default function RecruitmentPanel() {
  const { t, formatDate } = useI18n();
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ reload: null, items: [], error: false });
  // Aviso "pide esta materia" (plan F9.2): fila a confirmar y resultado.
  const [recruitRow, setRecruitRow] = useState(null);
  const [recruitBusy, setRecruitBusy] = useState(false);
  const [recruitError, setRecruitError] = useState(null);
  const [flash, setFlash] = useState(null); // { text, failed }

  useEffect(() => {
    let ignore = false;
    AdminService.getRecruitmentDemand().then((res) => {
      if (ignore) return;
      setState(res.success
        ? { reload, items: res.items || [], error: false }
        : { reload, items: [], error: true });
    });
    return () => { ignore = true; };
  }, [reload]);

  const loading = state.reload !== reload;
  const { items } = state;
  const uncovered = items.filter((r) => r.needsTutor);
  const waitingTotal = uncovered.reduce((sum, r) => sum + r.waiting, 0);

  const closeRecruit = () => {
    setRecruitRow(null);
    setRecruitError(null);
  };

  const confirmRecruit = async () => {
    if (!recruitRow) return;
    setRecruitBusy(true);
    setRecruitError(null);
    const res = await AdminService.sendCourseRecruitInvites(recruitRow.courseId);
    setRecruitBusy(false);
    if (!res.success) {
      setRecruitError(t(recruitErrorKey(res)));
      // La materia cambió desde que se abrió el tablero: se refresca detrás.
      if (res.status === 409) setReload((n) => n + 1);
      return;
    }
    const failed = res.failed?.length ?? 0;
    setFlash({
      text: t(`${NS}.recruit.result`, {
        code: res.course?.code ?? recruitRow.courseCode,
        sent: res.sent?.length ?? 0,
        skipped: res.skipped?.length ?? 0,
        failed,
      }),
      // Con algún correo rebotado se pinta como error: el admin debe verlo.
      failed: failed > 0,
    });
    closeRecruit();
    setReload((n) => n + 1);
  };

  const exportCsv = () => {
    const rows = items.map((r) => ({
      ...r,
      state: t(`${NS}.state.${supplyState(r)}`),
      oldestAt: r.oldestAt ? new Date(r.oldestAt).toISOString().slice(0, 10) : '',
    }));
    const columns = [
      { key: 'courseCode', header: t(`${NS}.columns.code`) },
      { key: 'courseName', header: t(`${NS}.columns.course`) },
      { key: 'waiting', header: t(`${NS}.columns.waiting`) },
      { key: 'oldestAt', header: t(`${NS}.columns.oldest`) },
      { key: 'listedTutors', header: t(`${NS}.columns.listed`) },
      { key: 'approvedTutors', header: t(`${NS}.columns.approved`) },
      { key: 'pendingRequests', header: t(`${NS}.columns.requests`) },
      { key: 'state', header: t(`${NS}.columns.state`) },
    ];
    downloadCsv(`calico-reclutamiento-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, columns));
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h3 className={`text-sm font-bold ${INK}`}>{t(`${NS}.title`)}</h3>
            <p className={`text-xs max-w-2xl ${MUTED}`}>{t(`${NS}.subtitle`)}</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setReload((n) => n + 1)} disabled={loading}>
              <RefreshCcw className={loading ? 'animate-spin' : ''} />
              {t(`${NS}.refresh`)}
            </Button>
            <Button size="sm" variant="secondary" onClick={exportCsv} disabled={loading || items.length === 0}>
              <Download />
              {t(`${NS}.exportCsv`)}
            </Button>
          </div>
        </div>

        {flash && <p role="status" className={flash.failed ? ERROR_BOX : SUCCESS_BOX}>{flash.text}</p>}

        {loading ? (
          <p className={`text-sm ${MUTED}`}>{t('common.loading')}</p>
        ) : state.error ? (
          <p className={ERROR_BOX}>{t(`${NS}.error`)}</p>
        ) : items.length === 0 ? (
          <p className={SUCCESS_BOX}>{t(`${NS}.empty`)}</p>
        ) : (
          <>
            <p className={`text-xs ${MUTED}`}>
              {t(plural(`${NS}.summaryCourses`, uncovered.length), { count: uncovered.length })}
              {' · '}
              {t(plural(`${NS}.summaryWaiting`, waitingTotal), { count: waitingTotal })}
            </p>
            <div className={TABLE_WRAP}>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={TH}>{t(`${NS}.columns.course`)}</th>
                    <th className={`${TH} text-right`}>{t(`${NS}.columns.waiting`)}</th>
                    <th className={TH}>{t(`${NS}.columns.oldest`)}</th>
                    <th className={`${TH} text-right`}>{t(`${NS}.columns.tutors`)}</th>
                    <th className={`${TH} text-right`}>{t(`${NS}.columns.requests`)}</th>
                    <th className={TH}>{t(`${NS}.columns.state`)}</th>
                    <th className={TH}>{t(`${NS}.columns.recruit`)}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const supply = supplyState(r);
                    return (
                      <tr key={r.courseId} className={TR}>
                        <td className={TD}>
                          <span className={`font-mono text-xs font-semibold ${INK}`}>{r.courseCode}</span>
                          <span className={`block ${INK}`}>{r.courseName}</span>
                        </td>
                        <td className={`${TD} text-right font-semibold ${INK}`}>{r.waiting}</td>
                        <td className={`${TD} whitespace-nowrap ${MUTED}`}>
                          {r.oldestAt ? formatDate(r.oldestAt, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                        </td>
                        <td className={`${TD} text-right ${MUTED}`}>
                          {t(`${NS}.tutorsValue`, { listed: r.listedTutors, approved: r.approvedTutors })}
                        </td>
                        <td className={`${TD} text-right`}>
                          {r.pendingRequests > 0 ? (
                            <Link
                              href={routes.ADMIN_PEOPLE_TAB('requests')}
                              className="text-xs font-semibold text-[var(--calico-orange-text)] hover:underline"
                            >
                              {t(`${NS}.requestsLink`, { count: r.pendingRequests })}
                            </Link>
                          ) : (
                            <span className={MUTED}>0</span>
                          )}
                        </td>
                        <td className={TD}>
                          <span className={`${CHIP} ${STATE_TONE[supply]}`}>{t(`${NS}.state.${supply}`)}</span>
                        </td>
                        <td className={TD}>
                          {r.needsTutor ? (
                            <div className="flex flex-col items-start gap-1">
                              {r.recruitableTutors > 0 && (
                                <Button size="sm" variant="secondary" onClick={() => { setFlash(null); setRecruitRow(r); }}>
                                  <Megaphone />
                                  {t(plural(`${NS}.recruit.button`, r.recruitableTutors), { count: r.recruitableTutors })}
                                </Button>
                              )}
                              {!r.recruitableTutors && !r.recruitableTomorrow && (
                                <span className={`text-xs ${MUTED}`}>
                                  {t(r.lastInvitedAt ? `${NS}.recruit.allInvited` : `${NS}.recruit.nobody`)}
                                </span>
                              )}
                              {r.recruitableTomorrow > 0 && (
                                <span className={`text-xs ${MUTED}`}>
                                  {t(plural(`${NS}.recruit.tomorrow`, r.recruitableTomorrow), { count: r.recruitableTomorrow })}
                                </span>
                              )}
                              {r.lastInvitedAt && (
                                <span className={`text-xs whitespace-nowrap ${MUTED}`}>
                                  {t(`${NS}.recruit.lastInvited`, {
                                    date: formatDate(r.lastInvitedAt, { day: '2-digit', month: 'short' }),
                                  })}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className={MUTED}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(recruitRow)}
        title={recruitRow && t(`${NS}.recruit.confirmTitle`, { code: recruitRow.courseCode })}
        message={recruitRow && (
          <>
            <p>
              {t(plural(`${NS}.recruit.confirmBody`, recruitRow.recruitableTutors), {
                count: recruitRow.recruitableTutors,
                course: recruitRow.courseName,
              })}
            </p>
            <p>
              {t(plural(`${NS}.recruit.confirmWaiting`, recruitRow.waiting), { count: recruitRow.waiting })}
              {' '}
              {t(`${NS}.recruit.confirmCooldown`, { days: COURSE_RECRUIT_COOLDOWN_DAYS })}
              {' '}
              {t(`${NS}.recruit.confirmDailyLimit`)}
            </p>
          </>
        )}
        confirmLabel={t(`${NS}.recruit.confirm`)}
        cancelLabel={t(`${NS}.recruit.cancel`)}
        busy={recruitBusy}
        error={recruitError}
        onConfirm={confirmRecruit}
        onCancel={closeRecruit}
      />

      <CourseNotifySubscriptions />
    </div>
  );
}
