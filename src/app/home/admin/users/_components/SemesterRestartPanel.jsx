'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarX2, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminService } from '@/app/services/core/AdminService';
import { useAuth } from '@/app/context/SecureAuthContext';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import ConfirmDialog from '../../eventos/_components/ConfirmDialog';
import {
  CARD, CHIP, ERROR_BOX, INK, INPUT, LABEL, MUTED, SUCCESS_BOX, TONE, errorKey,
} from '../../eventos/_components/ui';

const NS = 'admin.tutors.semester';

/**
 * Personas → Tutores: start of the semester (plan F9.8). One button deletes the
 * published hours of every tutor and restarts their first steps; below, who has
 * not finished them. Deleting asks to type a word first.
 * An admin who is also a tutor can see those steps as a new tutor would.
 * `onRestarted` lets the list under it reload.
 */
export default function SemesterRestartPanel({ onRestarted }) {
  const { t, formatDate } = useI18n();
  const { user } = useAuth();
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let ignore = false;
    AdminService.getSemesterStatus().then((res) => {
      if (ignore) return;
      setLoadFailed(!res.success);
      if (res.success) setStatus(res);
    });
    return () => { ignore = true; };
  }, [reload]);

  if (loadFailed) return <p role="alert" className={ERROR_BOX}>{t(`${NS}.loadError`)}</p>;
  if (!status) return null;

  const { last, hours, pending, total } = status;
  const word = t(`${NS}.word`);
  const matches = typed.trim().toUpperCase() === word;

  const close = () => {
    setOpen(false);
    setTyped('');
    setError(null);
  };

  const confirm = async () => {
    if (!matches) {
      setError(t(`${NS}.typeWord`, { word }));
      return;
    }
    setBusy(true);
    const res = await AdminService.restartSemester();
    setBusy(false);
    if (!res.success) {
      setError(t(res.error === 'RESTARTED_RECENTLY' ? `${NS}.tooSoon` : errorKey(res, `${NS}.error`)));
      return;
    }
    setResult({ tutors: res.tutorCount, blocks: res.blockCount });
    close();
    setReload((n) => n + 1);
    onRestarted?.();
  };

  return (
    <section aria-labelledby="semester-title" className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0">
          <h3 id="semester-title" className={`text-sm font-bold ${INK}`}>{t(`${NS}.title`)}</h3>
          <p className={`text-xs ${MUTED}`}>{t(`${NS}.hint`)}</p>
          <p className={`mt-1 text-xs ${MUTED}`}>
            {last
              ? t(`${NS}.last`, {
                date: formatDate(last.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }),
                name: last.by ?? '—',
              })
              : t(`${NS}.never`)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0 self-start">
          {user?.isTutor && (
            <Button asChild variant="secondary" size="sm">
              <a href={routes.TUTOR_FIRST_STEPS_PREVIEW} target="_blank" rel="noopener noreferrer">
                <Eye aria-hidden="true" />
                {t(`${NS}.preview`)}
              </a>
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => { setResult(null); setOpen(true); }}>
            <CalendarX2 aria-hidden="true" />
            {t(`${NS}.button`)}
          </Button>
        </div>
      </div>

      {result && <p role="status" className={SUCCESS_BOX}>{t(`${NS}.done`, result)}</p>}

      <details>
        <summary className={`cursor-pointer text-sm font-semibold ${INK}`}>
          {t(`${NS}.progress`, { done: total - pending.length, total })}
        </summary>
        <ul className="mt-2 divide-y divide-[var(--calico-slate-100)]">
          {pending.map((tutor) => (
            <li key={tutor.id} className="py-2 flex flex-col gap-1.5">
              <Link href={routes.ADMIN_TUTOR_DETAIL(tutor.id)} className={`text-sm font-medium hover:underline break-words ${INK}`}>
                {tutor.name || tutor.email}
              </Link>
              <span className="flex flex-wrap gap-1">
                {tutor.missing.map((step) => (
                  <span key={step} className={`${CHIP} ${TONE.warning}`}>{t(`${NS}.steps.${step}`)}</span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </details>

      <ConfirmDialog
        open={open}
        destructive
        busy={busy}
        error={error}
        title={t(`${NS}.confirmTitle`)}
        confirmLabel={t(`${NS}.confirm`)}
        onCancel={close}
        onConfirm={confirm}
        message={(
          <>
            <p>{t(`${NS}.confirmDeletes`, { tutors: hours.tutors, blocks: hours.blocks })}</p>
            <p>{t(`${NS}.confirmHidden`)}</p>
            <p>{t(`${NS}.confirmKeeps`)}</p>
          </>
        )}
      >
        <label className={`flex flex-col gap-1 ${LABEL}`}>
          {t(`${NS}.typeWord`, { word })}
          <input
            className={INPUT}
            value={typed}
            autoComplete="off"
            onChange={(e) => { setTyped(e.target.value); setError(null); }}
          />
        </label>
      </ConfirmDialog>
    </section>
  );
}
