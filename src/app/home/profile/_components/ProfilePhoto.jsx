'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { UserService } from '@/app/services/core/UserService';
import ProfilePictureViewer from '@/app/components/ProfilePictureViewer/ProfilePictureViewer';

const initialsOf = (name) => (
  String(name ?? '').trim().split(/\s+/).slice(0, 2).map((word) => word[0] ?? '').join('').toUpperCase() || '?'
);

/**
 * The photo and its camera button: without a photo it opens the file picker,
 * with one it offers to change or remove it. The file is compressed and goes
 * straight to S3; meanwhile the chosen picture is shown. `onChange(url | null)`
 * runs once the server saved it.
 */
export default function ProfilePhoto({ name, url, onChange }) {
  const { t } = useI18n();
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPress = (e) => { if (!boxRef.current?.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('mousedown', onPress);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPress);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const run = async (action, fallbackKey) => {
    setMenuOpen(false);
    setError('');
    setBusy(true);
    try {
      const result = await action();
      if (result.success) onChange(result.profilePictureUrl ?? null);
      else setError(result.error || t(fallbackKey));
    } catch (err) {
      setError(err.message || t(fallbackKey));
    } finally {
      setBusy(false);
      setPreview(null);
    }
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    setPreview(URL.createObjectURL(file));
    run(() => UserService.uploadProfilePicture(file), 'profile.picture.errorUpload');
  };

  const pickFile = () => { setMenuOpen(false); inputRef.current?.click(); };
  const shown = preview ?? url;
  const circle = 'size-32 rounded-full';

  return (
    <div className="flex flex-col items-center">
      <div ref={boxRef} className="relative">
        {shown ? (
          <ProfilePictureViewer src={shown} alt={name} className="rounded-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown} alt={name} className={`${circle} object-cover ${busy ? 'opacity-60' : ''}`} />
          </ProfilePictureViewer>
        ) : (
          <div aria-hidden="true" className={`${circle} flex items-center justify-center bg-[var(--role-soft)] text-[length:var(--type-h1)] font-bold text-[var(--role-text)]`}>
            {initialsOf(name)}
          </div>
        )}
        {busy && (
          <span role="status" aria-label={t('profile.picture.uploading')} className="absolute inset-0 grid place-items-center">
            <Loader2 aria-hidden="true" className="size-8 animate-spin text-[var(--calico-ink)] motion-reduce:animate-none" />
          </span>
        )}
        <span className="absolute bottom-0 right-0 rounded-full bg-[var(--card)] shadow-[var(--elev-2)]">
          <Button
            type="button"
            variant="icon"
            disabled={busy}
            aria-label={t(url ? 'profile.picture.change' : 'profile.picture.add')}
            aria-expanded={url ? menuOpen : undefined}
            onClick={() => (url ? setMenuOpen((open) => !open) : pickFile())}
          >
            <Camera aria-hidden="true" />
          </Button>
        </span>
        {menuOpen && (
          <div className="absolute left-1/2 top-full z-20 mt-2 flex w-48 -translate-x-1/2 flex-col gap-1 rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-1 shadow-[var(--elev-2)]">
            <Button type="button" variant="text" onClick={pickFile}>
              <Camera aria-hidden="true" />{t('profile.picture.change')}
            </Button>
            <Button type="button" variant="danger" onClick={() => run(() => UserService.deleteProfilePicture(), 'profile.picture.errorRemove')}>
              <Trash2 aria-hidden="true" />{t('profile.picture.remove')}
            </Button>
          </div>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        aria-label={t('profile.picture.change')}
        onChange={onFile}
        disabled={busy}
      />
      {error && <p role="alert" className="mt-2 text-[length:var(--type-caption)] text-[var(--calico-danger-strong)]">{error}</p>}
    </div>
  );
}
