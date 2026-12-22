'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import {
  DEFAULT_FOLLOW_UP_PERIOD,
  FOLLOW_UP_PERIODS,
  FOLLOW_UP_THRESHOLDS,
  followUpPeriodRange,
} from '@/shared/tutors/follow-up';
import AdminTabs from '../../_components/AdminTabs';
import {
  CHIP, ERROR_BOX, INK, MUTED, SUCCESS_BOX, TABLE_WRAP, TD, TH, TONE, TR,
} from '../../eventos/_components/ui';

const NS = 'admin.tutors.followUp';

/** Clave i18n en singular o plural según `count`. */
const plural = (key, count) => `${key}_${count === 1 ? 'one' : 'other'}`;

const DAY = { day: '2-digit', month: 'short', year: 'numeric' };

/** Un rechazo o una cancelación, con lo que el admin necesita para hablar con el tutor. */
function IncidentItem({ incident }) {
  const { t, formatDate } = useI18n();
  const kindKey = incident.kind === 'rejected' ? 'rejected' : incident.viaCalico ? 'viaCalico' : 'cancelled';
  return (
    <li className="flex flex-col gap-0.5 py-2 border-t border-[var(--calico-slate-100)] first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`${CHIP} ${incident.kind === 'rejected' ? TONE.warning : TONE.danger}`}>
          {t(`${NS}.incident.${kindKey}`)}
        </span>
        <span className={`text-xs ${MUTED}`}>{formatDate(incident.at, DAY)}</span>
      </div>
      <p className={`text-sm ${INK}`}>
        <span className="font-mono text-xs font-semibold">{incident.course?.code}</span>
        {' '}
        {incident.course?.name}
        <span className={`text-xs ${MUTED}`}>
          {' · '}
          {t(`${NS}.incident.session`, { date: formatDate(incident.startTimestamp, DAY) })}
        </span>
      </p>
      <p className={`text-xs ${MUTED}`}>
        {incident.reason ? t(`${NS}.incident.reason`, { reason: incident.reason }) : t(`${NS}.incident.noReason`)}
      </p>
    </li>
  );
}

/**
 * Personas → Seguimiento (plan F9.1): rechazos y cancelaciones de cada tutor
 * en el semestre, para hablar con él cuando llega a la regla del equipo
 * (5 rechazos, o 3 entre cancelaciones e inasistencias). Solo lectura: nada
 * aquí suspende ni avisa a nadie. Las inasistencias llegan con F7.
 */
export default function TutorFollowUpPanel() {
  const { t } = useI18n();
  const [period, setPeriod] = useState(DEFAULT_FOLLOW_UP_PERIOD);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ key: null, tutors: [], error: false });
  const [openId, setOpenId] = useState(null);
  const requestKey = `${period}:${reload}`;

  useEffect(() => {
    let ignore = false;
    AdminService.getTutorFollowUp(period).then((res) => {
      if (ignore) return;
      setState(res.success
        ? { key: requestKey, tutors: res.tutors || [], error: false }
        : { key: requestKey, tutors: [], error: true });
    });
    return () => { ignore = true; };
  }, [period, requestKey]);

  const loading = state.key !== requestKey;
  const withIncidents = state.tutors.filter((r) => r.rejected + r.cancelled > 0);
  const clean = state.tutors.length - withIncidents.length;
  const flagged = withIncidents.filter((r) => r.reasons?.length > 0).length;

  const periodItems = FOLLOW_UP_PERIODS.map((key) => ({
    key,
    label: t(`${NS}.periods.${key}`, { label: followUpPeriodRange(key).label ?? '' }),
  }));

  const changePeriod = (next) => {
    setOpenId(null);
    setPeriod(next);
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className={`text-sm font-bold ${INK}`}>{t(`${NS}.title`)}</h3>
          <p className={`text-xs max-w-2xl ${MUTED}`}>
            {t(`${NS}.subtitle`, {
              rejected: FOLLOW_UP_THRESHOLDS.rejected,
              cancelled: FOLLOW_UP_THRESHOLDS.cancelledOrNoShow,
            })}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
          <RefreshCcw className={loading ? 'animate-spin' : ''} />
          {t(`${NS}.refresh`)}
        </Button>
      </div>

      <AdminTabs
        mode="filter"
        size="sm"
        ariaLabel={t(`${NS}.periodLabel`)}
        active={period}
        onChange={changePeriod}
        items={periodItems}
      />

      {loading ? (
        <p className={`text-sm ${MUTED}`}>{t('common.loading')}</p>
      ) : state.error ? (
        <p className={ERROR_BOX}>{t(`${NS}.error`)}</p>
      ) : withIncidents.length === 0 ? (
        <p className={SUCCESS_BOX}>{t(`${NS}.empty`)}</p>
      ) : (
        <>
          <p className={`text-xs ${MUTED}`}>
            {t(plural(`${NS}.summary`, withIncidents.length), { count: withIncidents.length })}
            {' '}
            {flagged > 0 ? t(plural(`${NS}.flagged`, flagged), { count: flagged }) : t(`${NS}.flaggedNone`)}
          </p>
          {/* relative: los textos sr-only (absolutos) quedan dentro del scroll
              de la tabla y no ensanchan la página en el celular. */}
          <div className={`${TABLE_WRAP} relative`}>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={TH}>{t(`${NS}.columns.tutor`)}</th>
                  <th className={`${TH} text-right`}>{t(`${NS}.columns.held`)}</th>
                  <th className={`${TH} text-right`}>{t(`${NS}.columns.rejected`)}</th>
                  <th className={`${TH} text-right`}>{t(`${NS}.columns.cancelled`)}</th>
                  <th className={`${TH} text-right`}>{t(`${NS}.columns.noShows`)}</th>
                  <th className={TH}>{t(`${NS}.columns.status`)}</th>
                  <th className={TH}><span className="sr-only">{t(`${NS}.columns.detail`)}</span></th>
                </tr>
              </thead>
              <tbody>
                {withIncidents.map((r) => {
                  const open = openId === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className={TR}>
                        <td className={TD}>
                          <Link
                            href={routes.ADMIN_USER_DETAIL(r.id)}
                            className={`font-semibold ${INK} hover:underline`}
                          >
                            {r.name || r.email}
                          </Link>
                          <span className={`block text-xs ${MUTED}`}>{r.email}</span>
                          {r.suspended && (
                            <span className={`${CHIP} ${TONE.neutral} mt-1`}>{t(`${NS}.suspended`)}</span>
                          )}
                        </td>
                        <td className={`${TD} text-right ${MUTED}`}>{r.held}</td>
                        <td className={`${TD} text-right font-semibold ${INK}`}>{r.rejected}</td>
                        <td className={`${TD} text-right font-semibold ${INK}`}>{r.cancelled}</td>
                        <td className={`${TD} text-right ${MUTED}`}>
                          <span title={t(`${NS}.noShowsPending`)}>—</span>
                          <span className="sr-only">{t(`${NS}.noShowsPending`)}</span>
                        </td>
                        <td className={TD}>
                          {r.reasons?.length > 0 ? (
                            <div className="flex flex-col items-start gap-1">
                              <span className={`${CHIP} ${TONE.danger}`}>{t(`${NS}.status.talk`)}</span>
                              {r.reasons.map((reason) => (
                                <span key={reason} className={`text-xs whitespace-nowrap ${MUTED}`}>
                                  {t(`${NS}.reasons.${reason}`, {
                                    count: reason === 'rejected' ? r.rejected : r.cancelled + (r.noShows ?? 0),
                                    limit: FOLLOW_UP_THRESHOLDS[reason],
                                  })}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className={`text-xs ${MUTED}`}>{t(`${NS}.status.belowLimit`)}</span>
                          )}
                        </td>
                        <td className={TD}>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-expanded={open}
                            onClick={() => setOpenId(open ? null : r.id)}
                          >
                            {t(open ? `${NS}.detail.hide` : `${NS}.detail.show`)}
                          </Button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-[var(--calico-slate-50)]">
                          <td className={TD} colSpan={7}>
                            {r.incidents.length > 0 ? (
                              <ul className="flex flex-col">
                                {r.incidents.map((incident) => (
                                  <IncidentItem key={incident.id} incident={incident} />
                                ))}
                              </ul>
                            ) : (
                              <p className={`text-xs ${MUTED}`}>{t(`${NS}.detail.none`)}</p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!loading && !state.error && clean > 0 && (
        <p className={`text-xs ${MUTED}`}>{t(plural(`${NS}.clean`, clean), { count: clean })}</p>
      )}
      <p className={`text-xs ${MUTED}`}>{t(`${NS}.noShowsNote`)}</p>
    </section>
  );
}
