'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { useI18n } from '@/lib/i18n';
import { TUTOR_BIO_MAX_LENGTH } from '@/shared/config/profile';
import UniversityOptions from '@/app/components/UniversityOptions/UniversityOptions';
import ProfileModal, { Field } from './ProfileModal';

/**
 * Name, phone and university; a tutor also has the description and the Bre-B key.
 * `onSave(form)` resolves to true, or to the message of the server.
 */
export default function EditProfileModal({ initial, isTutor, onSave, onClose }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm((prev) => ({ ...prev, [name]: e.target.value })) });

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await onSave(form);
      if (result === true) onClose();
      else setError(typeof result === 'string' && result ? result : t('profile.editModal.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProfileModal title={t('profile.editModal.title')} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-[var(--space-3)]">
        <Field label={t('profile.editModal.name')} type="text" autoComplete="name" {...bind('name')} />
        <Field label={t('profile.editModal.phone')} type="tel" autoComplete="tel" {...bind('phone')} />
        <Field as="select" label={t('university.choice.label')} hint={t('university.choice.help')} {...bind('university')}>
          <UniversityOptions />
        </Field>
        {isTutor && (
          <>
            <Field
              as="textarea"
              rows={4}
              maxLength={TUTOR_BIO_MAX_LENGTH}
              label={t('profile.editModal.description')}
              placeholder={t('profile.descriptionPlaceholder')}
              hint={`${t('profile.aboutTutorDescription')} ${form.bio.length} / ${TUTOR_BIO_MAX_LENGTH}`}
              className="resize-y"
              {...bind('bio')}
            />
            <Field label={t('profile.editModal.llaveBreveLabel')} hint={t('profile.editModal.llaveBreveHelp')} type="text" {...bind('llave')} />
          </>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="flex-1" loading={saving}>{t('profile.editModal.save')}</Button>
          <Button type="button" variant="secondary" className="flex-1" disabled={saving} onClick={onClose}>{t('profile.editModal.cancel')}</Button>
        </div>
      </form>
    </ProfileModal>
  );
}
