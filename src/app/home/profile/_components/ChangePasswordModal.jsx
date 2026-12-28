'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import { AuthService } from '@/app/services/utils/AuthService';
import { PASSWORD_MIN_LENGTH } from '@/shared/utils/validation';
import ProfileModal, { Field } from './ProfileModal';

const CLOSE_AFTER_MS = 2000;
const ERROR_KEYS = {
  CURRENT_PASSWORD_INCORRECT: 'errorWrongPassword',
  PASSWORD_NOT_SET: 'errorNoPassword',
  RATE_LIMITED: 'errorTooMany',
};

function PasswordField(props) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <Field
      type={shown ? 'text' : 'password'}
      trailing={(
        <Button type="button" variant="icon" size="sm" aria-label={t(shown ? 'profile.security.hide' : 'profile.security.show')} onClick={() => setShown(!shown)}>
          <Icon aria-hidden="true" />
        </Button>
      )}
      {...props}
    />
  );
}

export default function ChangePasswordModal({ onClose }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm((prev) => ({ ...prev, [name]: e.target.value })) });

  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(onClose, CLOSE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [success, onClose]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.current || !form.next || !form.confirm) { setError(t('profile.security.errorEmpty')); return; }
    if (form.next.length < PASSWORD_MIN_LENGTH) { setError(t('profile.security.errorMinLength')); return; }
    if (form.next !== form.confirm) { setError(t('profile.security.errorMismatch')); return; }

    setSaving(true);
    try {
      await AuthService.changePassword(form.current, form.next);
      setSuccess(true);
    } catch (err) {
      setError(t(`profile.security.${ERROR_KEYS[err.message] ?? 'errorGeneric'}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProfileModal title={t('profile.security.changePassword')} onClose={onClose}>
      {success ? (
        <p role="status" className="rounded-[var(--radius-lg)] bg-[var(--calico-green-success-soft)] p-[var(--space-3)] text-center text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-green-success-text)]">
          {t('profile.security.success')}
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-[var(--space-3)]">
          {error && <Notice kind="error">{error}</Notice>}
          <PasswordField label={t('profile.security.currentPassword')} placeholder={t('profile.security.currentPasswordPlaceholder')} autoComplete="current-password" {...bind('current')} />
          <PasswordField label={t('profile.security.newPassword')} placeholder={t('profile.security.newPasswordPlaceholder')} autoComplete="new-password" {...bind('next')} />
          <PasswordField label={t('profile.security.confirmPassword')} placeholder={t('profile.security.confirmPasswordPlaceholder')} autoComplete="new-password" {...bind('confirm')} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="flex-1" loading={saving}>{t('profile.security.save')}</Button>
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>{t('profile.editModal.cancel')}</Button>
          </div>
        </form>
      )}
    </ProfileModal>
  );
}
