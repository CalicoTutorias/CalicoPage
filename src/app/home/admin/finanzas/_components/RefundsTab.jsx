'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button-admin';
import routes from '@/routes';
import { AdminFinanceService } from '@/app/services/core/AdminFinanceService';
import { useI18n } from '@/lib/i18n';
import ConfirmDialog from '../../eventos/_components/ConfirmDialog';
import {
  CARD, CHIP, ERROR_BOX, HINT, INK, INPUT, LABEL, MUTED, TABLE_WRAP, TD, TH, TONE, TR,
} from '../../eventos/_components/ui';
import TransferFields, { buildTransfer, emptyTransfer } from './TransferFields';
import { errorText } from './format';

const SHORT_DATE = { day: 'numeric', month: 'short', year: 'numeric' };

/**
 * Every refund still to make, on one screen: tutoring payments of sessions
 * that were canceled or rejected and prepaid packages closed with unused hours
 * (refunded right here) and the repasos with
 * payments waiting for theirs (recorded in each repaso's Pagos tab, linked),
 * plus the tutoring refunds already made.
 */
export default function RefundsTab() {
  const { t, formatCurrency, formatDate } = useI18n();
  const money = (n) => formatCurrency(n ?? 0, 'COP');
  const uid = useId();
  const id = (n) => `${uid}-${n}`;
  const [data, setData] = useState({ status: 'loading', pending: [], refunded: [], events: [], gmfRate: 0, error: null });
  const [refunding, setRefunding] = useState(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [transfer, setTransfer] = useState(emptyTransfer);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState(null);

  const apply = useCallback((res) => {
    setData(res.success
      ? { status: 'ready', pending: res.pending, refunded: res.refunded, events: res.events || [], gmfRate: res.gmfRate ?? 0, error: null }
      : { status: 'error', pending: [], refunded: [], events: [], gmfRate: 0, error: errorText(t, res) });
  }, [t]);

  const load = useCallback(() => AdminFinanceService.listSessionRefunds().then(apply), [apply]);

  useEffect(() => {
    let ignore = false;
    AdminFinanceService.listSessionRefunds().then((res) => { if (!ignore) apply(res); });
    return () => { ignore = true; };
  }, [apply]);

  // Why a package was closed is known already: the admin can still change it.
  const open = (r) => {
    setRefunding(r);
    setReason(r.packageId ? r.refundReason ?? t('admin.finance.refunds.packageUnusedReason') : '');
  };

  const close = () => {
    setRefunding(null);
    setAmount('');
    setReason('');
    setDialogError(null);
    setTransfer((prev) => ({ ...emptyTransfer(), accountId: prev.accountId }));
  };

  const confirm = async () => {
    const partial = amount.trim() === '' ? null : Number(amount);
    if (partial !== null && (!Number.isFinite(partial) || partial <= 0 || partial > refunding.refundMax)) {
      setDialogError(t('admin.finance.refund.amountInvalid'));
      return;
    }
    if (!reason.trim()) {
      setDialogError(t('admin.finance.rules.REASON_REQUIRED'));
      return;
    }
    setBusy(true);
    setDialogError(null);
    const built = await buildTransfer(transfer);
    if (!built.ok) {
      setBusy(false);
      setDialogError(t(built.errorKey));
      return;
    }
    const res = await AdminFinanceService.refundSessionPayment({
      ...(refunding.packageId ? { packageId: refunding.packageId } : { paymentId: refunding.paymentId }),
      ...(partial !== null ? { amount: partial } : {}),
      reason: reason.trim(),
      accountId: built.transfer.accountId,
      refundedAt: built.transfer.paidAt,
      ...(built.transfer.proofS3Key ? { proofS3Key: built.transfer.proofS3Key } : {}),
    });
    setBusy(false);
    if (!res.success) {
      setDialogError(errorText(t, res));
      return;
    }
    close();
    await load();
  };

  // What comes off the profit when this refund is recorded: the 4x1000 of the
  // outgoing transfer and the Wompi fee (never recovered), unless the session
  // was canceled under a rule or the package was closed: then it already came off that day.
  const refundCost = (r) => {
    const refunded = amount.trim() === '' ? r.refundDue : Number(amount) || 0;
    const gmf = Math.round(refunded * data.gmfRate);
    const wompi = r.packageId || r.session?.cancellationRule ? 0 : r.wompiFee ?? 0;
    return { wompi, gmf, total: wompi + gmf };
  };

  const sessionCell = (r) => (
    <td className={`${TD} ${INK}`}>
      <div>{(r.package ?? r.session)?.course?.name}</div>
      <div className={`text-xs ${MUTED}`}>
        {r.package
          ? t('admin.finance.refunds.packageRow', { hours: r.package.hours, unused: r.package.unusedHours, date: formatDate(r.chargedAt, SHORT_DATE) })
          : formatDate(r.session?.startTimestamp, SHORT_DATE)}
        {' · '}{r.tutor?.name}
      </div>
    </td>
  );

  if (data.status === 'loading') return <p className={`text-sm ${MUTED}`}>{t('common.loading')}</p>;
  if (data.status === 'error') return <p className={ERROR_BOX}>{data.error}</p>;

  return (
    <div className="flex flex-col gap-5">
      {data.events.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className={`text-sm font-bold ${INK}`}>{t('admin.finance.refunds.eventsTitle')}</h2>
          <p className={`text-xs ${MUTED}`}>{t('admin.finance.refunds.eventsHint')}</p>
          <ul className={`${CARD} divide-y divide-[var(--calico-slate-100)]`}>
            {data.events.map((e) => (
              <li key={e.eventId} className="flex items-center justify-between gap-3 flex-wrap px-4 py-3">
                <div className="min-w-0">
                  <p className={`text-sm font-semibold ${INK}`}>{e.title}</p>
                  <p className={`text-xs ${MUTED}`}>
                    {t('admin.finance.refunds.eventsRow', { count: e.count, amount: money(e.amount), date: formatDate(e.startsAt) })}
                  </p>
                </div>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`${routes.ADMIN_EVENT_DETAIL(e.eventId)}?tab=payments`}>{t('admin.finance.refunds.eventsOpen')}</Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className={`text-sm font-bold ${INK}`}>{t('admin.finance.refunds.pendingTitle')}</h2>
        <p className={`text-xs ${MUTED}`}>{t('admin.finance.refunds.pendingHint')}</p>
        {data.pending.length === 0 ? (
          <p className={`${CARD} p-5 text-sm ${MUTED}`}>{t('admin.finance.refunds.pendingEmpty')}</p>
        ) : (
          <div className={TABLE_WRAP}>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={TH}>{t('admin.finance.refunds.columns.session')}</th>
                  <th className={TH}>{t('admin.finance.refunds.columns.student')}</th>
                  <th className={TH}>{t('admin.finance.refunds.columns.status')}</th>
                  <th className={`${TH} text-right`}>{t('admin.finance.refunds.columns.charged')}</th>
                  <th className={`${TH} text-right`}>{t('admin.finance.refunds.columns.due')}</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody>
                {data.pending.map((r) => (
                  <tr key={r.packageId ?? r.paymentId} className={TR}>
                    {sessionCell(r)}
                    <td className={`${TD} ${INK}`}>
                      <div>{r.student?.name}</div>
                      <div className={`text-xs ${MUTED}`}>{r.student?.email}</div>
                      {r.package && (
                        <div className={`text-xs ${MUTED}`}>
                          {r.package.refundMethod
                            ? `${t(`packages.refund.${r.package.refundMethod}`)}: ${r.package.refundMethodDetails}`
                            : t('admin.finance.refunds.packageNoMethod')}
                        </div>
                      )}
                    </td>
                    <td className={TD}>
                      <span className={`${CHIP} ${TONE.warning}`}>{r.package ? t('admin.finance.refunds.packageClosed') : r.session?.status}</span>
                      {r.tutorAlreadyPaid && <p className={`${HINT} mt-1`}>{t('admin.finance.refunds.tutorAlreadyPaid')}</p>}
                    </td>
                    <td className={`${TD} text-right whitespace-nowrap font-semibold ${INK}`}>{money(r.amount)}</td>
                    <td className={`${TD} text-right whitespace-nowrap font-semibold ${INK}`}>
                      {money(r.refundDue)}
                      {r.refundPercent < 100 && (
                        <div className={`text-xs font-normal ${MUTED}`}>{t('admin.finance.refunds.percentOf', { percent: r.refundPercent })}</div>
                      )}
                    </td>
                    <td className={TD}>
                      <Button size="sm" variant="secondary" onClick={() => open(r)}>{t('admin.finance.refunds.refund')}</Button>
                      {r.viaWompi && (
                        <p className={`${HINT} mt-1 whitespace-nowrap`}>
                          {t('admin.finance.refunds.wompiLost', { amount: money(r.wompiFee) })}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={`text-sm font-bold ${INK}`}>{t('admin.finance.refunds.doneTitle')}</h2>
        {data.refunded.length === 0 ? (
          <p className={`${CARD} p-5 text-sm ${MUTED}`}>{t('admin.finance.refunds.doneEmpty')}</p>
        ) : (
          <div className={TABLE_WRAP}>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={TH}>{t('admin.finance.refunds.columns.session')}</th>
                  <th className={TH}>{t('admin.finance.refunds.columns.reason')}</th>
                  <th className={TH}>{t('admin.finance.refunds.columns.refundedAt')}</th>
                  <th className={`${TH} text-right`}>{t('admin.finance.refunds.columns.refunded')}</th>
                </tr>
              </thead>
              <tbody>
                {data.refunded.map((r) => (
                  <tr key={r.packageId ?? r.paymentId} className={TR}>
                    {sessionCell(r)}
                    <td className={`${TD} text-xs ${MUTED}`}>{r.refundReason || '—'}</td>
                    <td className={`${TD} whitespace-nowrap text-xs ${MUTED}`}>
                      {r.refundedAt ? formatDate(r.refundedAt, SHORT_DATE) : '—'}
                    </td>
                    <td className={`${TD} text-right whitespace-nowrap font-semibold ${INK}`}>
                      {money(r.refundAmount ?? r.amount)}
                      {r.refundAmount != null && r.refundAmount < r.amount && (
                        <div className={`text-xs ${MUTED}`}>{t('admin.finance.refunds.ofCharged', { amount: money(r.amount) })}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(refunding)}
        title={t('admin.finance.refunds.dialogTitle')}
        message={refunding && t('admin.finance.refunds.dialogBody', {
          amount: money(refunding.amount),
          due: money(refunding.refundDue),
          name: refunding.student?.name || refunding.student?.email || '—',
        })}
        confirmLabel={t('admin.finance.refunds.refund')}
        busy={busy}
        error={dialogError}
        onConfirm={confirm}
        onCancel={close}
      >
        <div className="flex flex-col gap-3 mt-3">
          {refunding && (() => {
            const cost = refundCost(refunding);
            return (
              <div className={`${CARD} p-3 flex flex-col gap-1 text-sm`}>
                <p className={`font-semibold ${INK}`}>{t('admin.finance.refunds.costTitle')}</p>
                {cost.wompi > 0 && (
                  <div className="flex justify-between gap-3">
                    <span className={MUTED}>{t('admin.finance.refunds.costWompi')}</span>
                    <span className={INK}>{money(cost.wompi)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className={MUTED}>{t('admin.finance.refunds.costGmf')}</span>
                  <span className={INK}>{money(cost.gmf)}</span>
                </div>
                <div className="flex justify-between gap-3 font-semibold">
                  <span className={INK}>{t('admin.finance.refunds.costTotal')}</span>
                  <span className={INK}>{money(cost.total)}</span>
                </div>
                <p className={HINT}>{t('admin.finance.refunds.costHint')}</p>
              </div>
            );
          })()}
          <div className="flex flex-col gap-1">
            <label htmlFor={id('amount')} className={LABEL}>{t('admin.finance.refund.amount')}</label>
            <input
              id={id('amount')} type="number" inputMode="numeric" min={1} step={1}
              value={amount} onChange={(e) => setAmount(e.target.value)}
              placeholder={refunding ? String(refunding.refundDue) : ''} disabled={busy} className={INPUT}
            />
            <p className={HINT}>{t('admin.finance.refunds.amountHint')}</p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={id('reason')} className={LABEL}>{t('admin.finance.refunds.reason')}</label>
            <input
              id={id('reason')} type="text" maxLength={500}
              value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} className={INPUT}
            />
          </div>
          <TransferFields value={transfer} onChange={setTransfer} disabled={busy} />
        </div>
      </ConfirmDialog>
    </div>
  );
}
