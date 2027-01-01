'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { canVerifyEmailOf, universityForEmail } from '@/shared/universities/universities';
import { UniversityEmailService } from '@/app/services/core/UniversityEmailService';
import { Field } from './ProfileModal';

const TEXT = 'text-[length:var(--type-body-sm)] text-[var(--calico-ink)] [overflow-wrap:anywhere]';

/**
 * One line that asks for the university email, for students and tutors. There is
 * nothing to ask who signed up with one or already confirmed it, nor
 * who chose a university whose emails we cannot verify (or none): they get none.
 * Nobody else sees the email or the badge.
 */
export default function UniversityEmailLine({ loginEmail, university, verifiedUniversity }) {
  if (!canVerifyEmailOf(university) || verifiedUniversity || universityForEmail(loginEmail)) return null;
  return <ConfirmLine />;
}

function ConfirmLine() {
  const { t } = useI18n();
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { error: boolean, text }

  const load = useCallback(() => UniversityEmailService.getStatus().then((res) => {
    if (res.ok) setStatus(res.status);
    setLoadError(!res.ok);
  }), []);

  useEffect(() => { load(); }, [load]);

  const errorText = (res) => {
    if (res.code === 'COOLDOWN' || (!res.code && res.httpStatus === 429)) {
      return t('university.errors.COOLDOWN', { seconds: res.retryAfterSeconds ?? 60 });
    }
    const key = `university.errors.${res.code}`;
    return res.code && t(key) !== key ? t(key) : t('university.errors.generic');
  };

  const send = async (target) => {
    if (!universityForEmail(target)) {
      setMessage({ error: true, text: t('university.errors.DOMAIN_NOT_ALLOWED') });
      return;
    }
    setBusy(true);
    setMessage(null);
    const res = await UniversityEmailService.requestVerification(target);
    setBusy(false);
    if (!res.ok) {
      setMessage({ error: true, text: errorText(res) });
      return;
    }
    setStatus(res.status);
    setOpen(false);
    setEmail('');
    setMessage({ error: false, text: t('university.sent', { email: target }) });
  };

  const close = () => { setOpen(false); setEmail(''); setMessage(null); };
  const box = 'mt-[var(--space-2)] flex flex-col gap-2 rounded-[var(--radius-md)] bg-[var(--role-soft)] p-[var(--space-2)]';

  if (loadError) {
    return (
      <div className={box}>
        <p className={TEXT}>{t('university.errors.load')}</p>
        <Button variant="link" size="sm" className="self-start" onClick={load}>{t('university.retry')}</Button>
      </div>
    );
  }
  if (!status || status.email) return null;

  const pending = status.pendingEmail;
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className={`${TEXT} min-w-0 flex-[1_1_12rem]`}>
          {pending ? t('university.pending', { email: pending }) : t('university.description')}
        </p>
        {!open && (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {pending && (
              <Button variant="link" size="sm" disabled={busy} onClick={() => send(pending)}>{t('university.resend')}</Button>
            )}
            <Button variant={pending ? 'link' : 'secondary'} size="sm" disabled={busy} onClick={() => { setOpen(true); setMessage(null); }}>
              {t(pending ? 'university.change' : 'university.confirmAction')}
            </Button>
          </div>
        )}
      </div>
      {open && (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); send(email.trim()); }}>
          <Field
            label={t('university.emailLabel')}
            hint={t('university.privacy')}
            type="email"
            inputMode="email"
            placeholder={t('university.placeholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            required
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={busy} disabled={!email.trim()}>{t('university.send')}</Button>
            <Button type="button" size="sm" variant="text" disabled={busy} onClick={close}>{t('university.cancel')}</Button>
          </div>
        </form>
      )}
      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={`text-[length:var(--type-body-sm)] ${message.error ? 'text-[var(--calico-danger-strong)]' : 'text-[var(--calico-green-success-text)]'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
