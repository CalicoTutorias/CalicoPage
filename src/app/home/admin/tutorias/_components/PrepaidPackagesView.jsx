'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Search, Undo2, UserRoundCog } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useI18n } from '@/lib/i18n';
import AdminTabs from '../../_components/AdminTabs';
import ConfirmDialog from '../../eventos/_components/ConfirmDialog';
import { CARD, CHIP, ERROR_BOX, HINT, INFO_BOX, INK, INPUT, LABEL, MUTED, SUCCESS_BOX, TONE } from '../../eventos/_components/ui';

const NS = 'admin.sessions.packages';
const PAGE_SIZE = 25;
const FILTERS = ['ACTIVE', 'CLOSED', 'all'];
const KNOWN_ERRORS = new Set([
  'PACKAGE_NOT_FOUND', 'PACKAGE_CLOSED', 'PACKAGE_EXPIRED', 'PACKAGE_HAS_SESSIONS', 'PACKAGE_NO_HOURS_LEFT',
  'PACKAGE_TUTOR_DECLINED', 'SAME_TUTOR', 'SELF_BOOKING', 'TUTOR_NOT_OFFERING',
]);
const SHORT_DATE = { day: 'numeric', month: 'short', year: 'numeric' };

const hoursLeft = (pkg) => pkg.remainingMinutes / 60;

function errorText(res, t) {
  if (res?.status === 429) return t(`${NS}.errors.RATE_LIMITED`);
  return t(`${NS}.errors.${KNOWN_ERRORS.has(res?.error) ? res.error : 'generic'}`);
}

/** The state of a package in one chip, and what happened to its money once closed. */
function statusOf(pkg, t, cop) {
  if (pkg.status === 'ACTIVE') {
    return pkg.blocked.tutor === 'PACKAGE_EXPIRED'
      ? { tone: TONE.warning, label: t(`${NS}.status.expired`) }
      : { tone: TONE.success, label: t(`${NS}.status.active`) };
  }
  if (pkg.refund) {
    const done = pkg.refund.status === 'Refunded';
    return {
      tone: done ? TONE.neutral : TONE.warning,
      label: t(`${NS}.status.${done ? 'refunded' : 'refundPending'}`),
      detail: t(`${NS}.${done ? 'refundDone' : 'refundPending'}`, { amount: cop(pkg.refund.amount) }),
      toRefunds: !done,
    };
  }
  return {
    tone: TONE.neutral,
    label: t(`${NS}.status.closed`),
    detail: pkg.forfeitedAmount > 0 ? t(`${NS}.forfeited`, { amount: cop(pkg.forfeitedAmount) }) : null,
  };
}

/** What has to be solved first when sessions are still open: they are canceled or decided in "Todas". */
function OpenSessions({ pkg }) {
  const { t, formatDateTime } = useI18n();
  return (
    <div className={`${INFO_BOX} flex flex-col gap-1`}>
      <p>{t(`${NS}.openSessions`)}</p>
      <ul className="list-disc pl-5">
        {pkg.openSessions.map((s) => (
          <li key={s.id}>
            {formatDateTime(s.startTimestamp)}
            {s.ended && ` · ${t(`${NS}.sessionEnded`)}`}
          </li>
        ))}
      </ul>
      <Link
        href={`/home/admin/tutorias?search=${encodeURIComponent(pkg.student.email)}`}
        className="font-semibold underline self-start"
      >
        {t(`${NS}.seeSessions`)}
      </Link>
    </div>
  );
}

function PackageCard({ pkg, onRefund, onChangeTutor }) {
  const { t, formatCurrency, formatDate } = useI18n();
  const cop = (n) => formatCurrency(n, 'COP');
  const active = pkg.status === 'ACTIVE';
  const status = statusOf(pkg, t, cop);
  return (
    <li className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`text-sm font-semibold ${INK}`}>{pkg.student.name}</p>
          <p className={`text-xs break-all ${MUTED}`}>{pkg.student.email}</p>
        </div>
        <span className={`${CHIP} ${status.tone}`}>{status.label}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="min-w-0">
          <p className={LABEL}>{t(`${NS}.columns.course`)}</p>
          <p className={`text-sm ${INK}`}>{pkg.course.name}</p>
          <p className={`text-xs ${MUTED}`}>{t(`${NS}.with`, { tutor: pkg.tutor.name })}</p>
        </div>
        <div>
          <p className={LABEL}>{t(`${NS}.columns.hours`)}</p>
          <p className={`text-sm ${INK}`}>
            {active
              ? t(`${NS}.left`, { left: hoursLeft(pkg), total: pkg.hours })
              : t(`${NS}.used`, { used: pkg.hours - hoursLeft(pkg), total: pkg.hours })}
          </p>
          <p className={`text-xs ${MUTED}`}>
            {active
              ? t(`${NS}.until`, { date: formatDate(pkg.lastDay, SHORT_DATE) })
              : t(`${NS}.closedOn`, { date: formatDate(pkg.closedAt, SHORT_DATE) })}
          </p>
        </div>
        <div>
          <p className={LABEL}>{t(`${NS}.columns.paid`)}</p>
          <p className={`text-sm ${INK}`}>{cop(pkg.amount)}</p>
          <p className={`text-xs ${MUTED}`}>{formatDate(pkg.paidAt, SHORT_DATE)}</p>
        </div>
      </div>

      {status.detail && (
        <p className={`text-sm ${INK}`}>
          {status.detail}{' '}
          {status.toRefunds && (
            <Link href="/home/admin/finanzas?tab=refunds" className="font-semibold underline">{t(`${NS}.goToRefunds`)}</Link>
          )}
        </p>
      )}

      {active && pkg.openSessions.length > 0 && <OpenSessions pkg={pkg} />}
      {active && pkg.openSessions.length === 0 && pkg.blocked.refund === 'PACKAGE_NO_HOURS_LEFT' && (
        <p className={HINT}>{t(`${NS}.allUsed`)}</p>
      )}

      {active && !(pkg.blocked.refund && pkg.blocked.tutor) && (
        <div className="flex flex-wrap gap-2">
          {!pkg.blocked.tutor && (
            <Button type="button" variant="secondary" size="sm" onClick={() => onChangeTutor(pkg)}>
              <UserRoundCog />
              {t(`${NS}.tutor.open`)}
            </Button>
          )}
          {!pkg.blocked.refund && (
            <Button type="button" variant="secondary" size="sm" onClick={() => onRefund(pkg)}>
              <Undo2 />
              {t(`${NS}.refund.open`)}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function RefundDialog({ pkg, onClose, onDone }) {
  const { t, formatCurrency } = useI18n();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const amount = formatCurrency(pkg.refundable, 'COP');

  const confirm = async () => {
    if (!reason.trim()) {
      setError(t(`${NS}.errors.REASON_REQUIRED`));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await AdminService.refundPackage(pkg.id, reason.trim());
    setBusy(false);
    if (res.success) onDone(t(`${NS}.refund.done`, { amount, student: pkg.student.name }));
    else setError(errorText(res, t));
  };

  return (
    <ConfirmDialog
      open
      destructive
      busy={busy}
      error={error}
      title={t(`${NS}.refund.title`)}
      message={(
        <>
          <p>{t(`${NS}.refund.body`, { student: pkg.student.name, amount, hours: hoursLeft(pkg) })}</p>
          <p>{t(`${NS}.refund.next`)}</p>
        </>
      )}
      confirmLabel={t(`${NS}.refund.confirm`)}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <label className="flex flex-col gap-1">
        <span className={LABEL}>{t(`${NS}.refund.reason`)}</span>
        <textarea
          className={INPUT}
          rows={2}
          maxLength={500}
          value={reason}
          placeholder={t(`${NS}.refund.reasonPlaceholder`)}
          onChange={(e) => {
            setReason(e.target.value);
            setError(null);
          }}
        />
      </label>
    </ConfirmDialog>
  );
}

function ChangeTutorDialog({ pkg, onClose, onDone }) {
  const { t } = useI18n();
  const [candidates, setCandidates] = useState(null);
  const [tutorId, setTutorId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    AdminService.listPackageTutors(pkg.id).then((res) => {
      if (ignore) return;
      setCandidates(res.success ? res.candidates : []);
      if (!res.success) setError(errorText(res, t));
    });
    return () => { ignore = true; };
  }, [pkg.id, t]);

  const chosen = candidates?.find((c) => c.id === tutorId);
  const available = candidates?.some((c) => c.acceptsPackages);

  const confirm = async () => {
    if (!chosen) {
      setError(t(`${NS}.errors.TUTOR_REQUIRED`));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await AdminService.changePackageTutor(pkg.id, tutorId);
    setBusy(false);
    if (res.success) onDone(t(`${NS}.tutor.done`, { hours: hoursLeft(pkg), student: pkg.student.name, tutor: chosen.name }));
    else setError(errorText(res, t));
  };

  return (
    <ConfirmDialog
      open
      busy={busy}
      error={error}
      title={t(`${NS}.tutor.title`)}
      message={(
        <>
          <p>{t(`${NS}.tutor.body`, { hours: hoursLeft(pkg), student: pkg.student.name, tutor: pkg.tutor.name })}</p>
          <p>{t(`${NS}.tutor.next`)}</p>
        </>
      )}
      confirmLabel={t(`${NS}.tutor.confirm`)}
      onConfirm={confirm}
      onCancel={onClose}
    >
      {!candidates && <p className={HINT}>{t('common.loading')}</p>}
      {candidates && !available && !error && <p className={INFO_BOX}>{t(`${NS}.tutor.none`)}</p>}
      {candidates?.length > 0 && (
        <label className="flex flex-col gap-1">
          <span className={LABEL}>{t(`${NS}.tutor.label`)}</span>
          <select
            className={INPUT}
            value={tutorId}
            onChange={(e) => {
              setTutorId(e.target.value);
              setError(null);
            }}
          >
            <option value="">{t(`${NS}.tutor.placeholder`)}</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.acceptsPackages}>
                {c.acceptsPackages ? c.name : t(`${NS}.tutor.declined`, { name: c.name })}
              </option>
            ))}
          </select>
        </label>
      )}
    </ConfirmDialog>
  );
}

/**
 * Tutorías → Paquetes: the prepaid packages students bought on the page. When
 * a tutor cannot go on, the admin gives the hours left to another tutor or
 * gives their money back (the transfer is then recorded in Dinero →
 * Devoluciones). Manual packages live in "Registrar manual".
 */
export default function PrepaidPackagesView() {
  const { t } = useI18n();
  const [filter, setFilter] = useState('ACTIVE');
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  // Last settled response, tagged with the request it answers.
  const [result, setResult] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'refund' | 'tutor', pkg }
  const [notice, setNotice] = useState(null);
  const requestKey = JSON.stringify([filter, search, page, reload]);

  useEffect(() => {
    let ignore = false;
    AdminService.listPrepaidPackages({
      status: filter === 'all' ? undefined : filter, search, limit: PAGE_SIZE, offset: page * PAGE_SIZE,
    }).then((res) => {
      if (ignore) return;
      setResult({ key: requestKey, items: res.success ? res.items : [], total: res.success ? res.total : 0, failed: res.success ? null : res });
    });
    return () => { ignore = true; };
  }, [requestKey, filter, search, page]);

  const loading = result?.key !== requestKey;
  const items = result?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));

  const show = (patch) => {
    setPage(0);
    setNotice(null);
    patch();
  };
  const done = (message) => {
    setDialog(null);
    setNotice(message);
    setPage(0);
    setReload((n) => n + 1);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className={`text-xs max-w-3xl leading-relaxed ${MUTED}`}>{t(`${NS}.subtitle`)}</p>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-end sm:justify-between">
        <AdminTabs
          mode="filter"
          size="sm"
          className="self-start"
          ariaLabel={t(`${NS}.filterLabel`)}
          active={filter}
          onChange={(key) => show(() => setFilter(key))}
          items={FILTERS.map((key) => ({ key, label: t(`${NS}.filters.${key}`) }))}
        />
        <form
          role="search"
          className="flex gap-2 sm:w-96"
          onSubmit={(e) => {
            e.preventDefault();
            show(() => setSearch(draft.trim()));
          }}
        >
          <input
            type="search"
            className={INPUT}
            value={draft}
            maxLength={100}
            aria-label={t(`${NS}.search`)}
            placeholder={t(`${NS}.search`)}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="secondary" aria-label={t(`${NS}.searchSubmit`)}>
            <Search />
          </Button>
        </form>
      </div>

      {notice && <p role="status" className={SUCCESS_BOX}>{notice}</p>}

      {result?.failed && !loading && (
        <div role="alert" className={`${ERROR_BOX} flex items-center justify-between gap-2 flex-wrap`}>
          {result.failed.status === 429 ? t(`${NS}.errors.RATE_LIMITED`) : t(`${NS}.errors.load`)}
          <Button variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>{t(`${NS}.retry`)}</Button>
        </div>
      )}

      {loading && !result && <p className={`${CARD} p-5 text-sm ${MUTED}`}>{t('common.loading')}</p>}

      {!loading && !result.failed && items.length === 0 && (
        <p className={`${CARD} p-5 text-sm ${MUTED}`}>{t(`${NS}.${search ? 'noMatches' : `empty.${filter}`}`)}</p>
      )}

      {items.length > 0 && (
        <ul className={`flex flex-col gap-3 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {items.map((pkg) => (
            <PackageCard
              key={pkg.id}
              pkg={pkg}
              onRefund={(p) => setDialog({ kind: 'refund', pkg: p })}
              onChangeTutor={(p) => setDialog({ kind: 'tutor', pkg: p })}
            />
          ))}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <span className={HINT}>{t(`${NS}.page`, { page: page + 1, total: totalPages })}</span>
          <Button variant="secondary" size="sm" aria-label={t(`${NS}.previous`)} disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>
            <ChevronLeft />
          </Button>
          <Button variant="secondary" size="sm" aria-label={t(`${NS}.next`)} disabled={page + 1 >= totalPages || loading} onClick={() => setPage(page + 1)}>
            <ChevronRight />
          </Button>
        </div>
      )}

      {dialog?.kind === 'refund' && <RefundDialog pkg={dialog.pkg} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'tutor' && <ChangeTutorDialog pkg={dialog.pkg} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
