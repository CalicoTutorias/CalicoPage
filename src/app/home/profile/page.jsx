'use client';

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Edit3, Shield, Lock, Eye, EyeOff, Settings, LogOut, X, GraduationCap, Clock, ArrowRight, Calendar, BookOpen, Camera, Trash2, Loader2, Star } from 'lucide-react';
import Link from 'next/link';
import routes from '../../../routes';
import { useAuth } from '../../context/SecureAuthContext';
import { useI18n } from '../../../lib/i18n';
import { AuthService } from '../../services/utils/AuthService';
import { UserService } from '../../services/core/UserService';
import { TutoringSessionService } from '../../services/core/TutoringSessionService';
import { AvailabilityService } from '../../services/core/AvailabilityService';
import { authFetch } from '../../services/authFetch';
import { TUTOR_BIO_MAX_LENGTH } from '@/shared/config/profile';
import { PASSWORD_MIN_LENGTH } from '@/shared/utils/validation';
import { AvailabilityBadge } from '../../components/AvailabilityStatus/AvailabilityStatus';
import { HiddenProfileAlert, PROFILE_PHOTO_ANCHOR } from '../../components/AvailabilityNudgeBanner/AvailabilityNudgeBanner';
import { isHiddenFromStudents } from '@/shared/availability/listing-visibility';
import { useScrollReveal } from '../../hooks/useScrollReveal';
import ProfilePictureViewer from '../../components/ProfilePictureViewer/ProfilePictureViewer';
import { Button } from '@/components/ui/button';
import UniversityEmailCard from './_components/UniversityEmailCard';
import TutorPreferencesCard from './_components/TutorPreferencesCard';
import './Profile.css';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';


// ─── Avatar ───────────────────────────────────────────────────────────────────

function Avatar({ name, profilePictureUrl, size = 'lg', isTutor = false }) {
  const initials = (name || '')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

  const sizeClass = size === 'xl' ? 'w-28 h-28 text-4xl' : size === 'lg' ? 'w-20 h-20 text-2xl' : 'w-10 h-10 text-sm';
  const ringClass = isTutor ? 'ring-blue-100' : 'ring-orange-100';
  const fallbackBg = isTutor ? 'bg-[var(--calico-blue-tutor)] text-white' : 'bg-[var(--calico-orange)] text-[var(--calico-on-orange)]';

  if (profilePictureUrl) {
    return (
      <img
        src={profilePictureUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover ring-4 ${ringClass}`}
      />
    );
  }

  return (
    <div className={`${sizeClass} rounded-full ring-4 ${ringClass} ${fallbackBg} flex items-center justify-center font-bold flex-shrink-0`}>
      {initials}
    </div>
  );
}

// ─── Profile Picture Uploader ──────────────────────────────────────────────────
// Wraps <Avatar> with a camera-icon overlay button. Clicking opens the file
// picker; the file is compressed, uploaded directly to S3 via a presigned URL,
// and the new URL is persisted on the User row. Shows an optimistic preview
// while uploading, surfaces errors inline, and offers a small popover with
// "Cambiar" / "Eliminar" when a picture already exists.

function ProfilePictureUploader({ name, profilePictureUrl, isTutor, t, onUploaded, onRemoved }) {
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null); // object URL while uploading
  const [menuOpen, setMenuOpen] = useState(false);

  // Clean up the object URL we created for the optimistic preview.
  useEffect(() => {
    return () => { if (preview) URL.revokeObjectURL(preview); };
  }, [preview]);

  // Dismiss the popover when clicking outside.
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e) => {
      if (!e.target.closest?.('[data-pp-menu]') && !e.target.closest?.('[data-pp-trigger]')) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handler);
    return () => window.removeEventListener('mousedown', handler);
  }, [menuOpen]);

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;

    setError('');
    setMenuOpen(false);

    // Optimistic preview from the raw file (before compression finishes).
    const objUrl = URL.createObjectURL(file);
    setPreview(objUrl);
    setUploading(true);

    try {
      const result = await UserService.uploadProfilePicture(file);
      if (!result.success) {
        setError(result.error || t('profile.picture.errorUpload'));
        return;
      }
      // Refresh from server so every component re-reads the new URL.
      await onUploaded(result.profilePictureUrl);
    } catch (err) {
      setError(err.message || t('profile.picture.errorUpload'));
    } finally {
      setUploading(false);
      setPreview(null);
    }
  };

  const handleRemove = async () => {
    setMenuOpen(false);
    setError('');
    setUploading(true);
    try {
      const result = await UserService.deleteProfilePicture();
      if (!result.success) {
        setError(result.error || t('profile.picture.errorRemove'));
        return;
      }
      await onRemoved();
    } catch (err) {
      setError(err.message || t('profile.picture.errorRemove'));
    } finally {
      setUploading(false);
    }
  };

  const handleTriggerClick = () => {
    // No picture yet → straight to file picker. Picture exists → show menu.
    if (profilePictureUrl) {
      setMenuOpen((v) => !v);
    } else {
      fileInputRef.current?.click();
    }
  };

  const ringClass = isTutor ? 'ring-blue-100' : 'ring-orange-100';
  const triggerBg = isTutor
    ? 'bg-[var(--calico-blue-tutor)] hover:bg-[var(--calico-blue-tutor-dark)] text-white'
    : 'bg-[var(--calico-orange)] hover:bg-[var(--calico-orange-strong)] text-[var(--calico-on-orange)]';
  const fallbackBg = isTutor ? 'bg-[var(--calico-blue-tutor)] text-white' : 'bg-[var(--calico-orange)] text-[var(--calico-on-orange)]';

  // Initials are computed here (mirroring <Avatar>) because we render our own
  // larger circle and don't go through the shared component.
  const initials = (name || '')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

  // While uploading, show the preview (or current pic) with a semi-opaque
  // overlay + spinner so the user sees their action took effect.
  const showPreviewUrl = preview ?? profilePictureUrl;

  // Dimensions: significantly larger than the previous w-28 (112px). Scales
  // responsively so the avatar dominates the identity card without crowding
  // on mobile.
  const sizeClasses = 'w-32 h-32 sm:w-36 sm:h-36 lg:w-44 lg:h-44';
  const textSizeClass = 'text-4xl sm:text-5xl lg:text-6xl';

  return (
    <div className="relative inline-block">
      <div className="ring-4 ring-white rounded-full relative shadow-lg">
        {showPreviewUrl ? (
          <ProfilePictureViewer src={showPreviewUrl} alt={name} className="rounded-full">
            <img
              src={showPreviewUrl}
              alt={name}
              className={`${sizeClasses} rounded-full object-cover ring-4 ${ringClass} ${uploading ? 'opacity-60' : ''}`}
            />
          </ProfilePictureViewer>
        ) : (
          <div className={`${sizeClasses} rounded-full ring-4 ${ringClass} ${fallbackBg} flex items-center justify-center font-bold ${textSizeClass}`}>
            {initials}
          </div>
        )}

        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/25">
            <Loader2 className="w-8 h-8 text-white animate-spin" />
          </div>
        )}
      </div>

      {/* Hidden file input — triggered programmatically */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={handleFileSelected}
        disabled={uploading}
      />

      {/* Camera trigger button at bottom-right of the avatar */}
      <button
        type="button"
        data-pp-trigger
        onClick={handleTriggerClick}
        disabled={uploading}
        aria-label={t('profile.picture.change')}
        className={`absolute bottom-1 right-1 sm:bottom-2 sm:right-2 ${triggerBg} p-2.5 lg:p-3 rounded-full shadow-lg ring-2 ring-white transition disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        <Camera className="w-4 h-4 lg:w-5 lg:h-5" />
      </button>

      {/* Menu shown when a picture already exists */}
      {menuOpen && (
        <div
          data-pp-menu
          className="absolute left-1/2 -translate-x-1/2 top-full mt-2 bg-white rounded-xl shadow-lg ring-1 ring-gray-100 py-1 w-44 z-20"
        >
          <button
            type="button"
            onClick={() => { setMenuOpen(false); fileInputRef.current?.click(); }}
            className="w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
          >
            <Camera className="w-3.5 h-3.5" />
            {t('profile.picture.change')}
          </button>
          <button
            type="button"
            onClick={handleRemove}
            className="w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t('profile.picture.remove')}
          </button>
        </div>
      )}

      {/* Inline error message */}
      {error && (
        <p className="absolute left-1/2 -translate-x-1/2 top-full mt-2 whitespace-nowrap max-w-[16rem] truncate text-xs text-red-600 bg-red-50 px-2 py-1 rounded-md">
          {error}
        </p>
      )}
    </div>
  );
}

// ─── Edit Profile Modal ────────────────────────────────────────────────────────

function EditProfileModal({ open, onClose, userData, onSave, t, isTutor = false }) {
  const [form, setForm] = useState({ name: '', phone: '', bio: '', llave: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && userData) {
      setForm({
        name: userData.name || '',
        phone: userData.phone || '',
        bio: isTutor ? (userData.bio || '') : '',
        llave: isTutor ? (userData.llave || '') : '',
      });
      setError('');
    }
  }, [open, userData, isTutor]);

  if (!open) return null;

  const focusRing = isTutor ? 'focus:ring-blue-400' : 'focus:ring-orange-400';
  const saveBtn = isTutor ? 'bg-[var(--calico-blue-tutor)] hover:bg-[var(--calico-blue-tutor-dark)] text-white' : 'bg-[var(--calico-orange)] hover:bg-[var(--calico-orange-strong)] text-[var(--calico-on-orange)]';

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-label={t('profile.editModal.title')} className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-gray-800">{t('profile.editModal.title')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">{t('profile.editModal.name')}</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={`w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${focusRing} focus:border-transparent transition`}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1.5">{t('profile.editModal.phone')}</label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={`w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${focusRing} focus:border-transparent transition`}
            />
          </div>
          {isTutor && (
            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1.5">{t('profile.editModal.description')}</label>
              <textarea
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                rows={3}
                maxLength={TUTOR_BIO_MAX_LENGTH}
                className={`w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${focusRing} focus:border-transparent transition resize-none`}
                placeholder={t('profile.descriptionPlaceholder')}
              />
              <p className="text-xs text-gray-400 mt-1 text-right">
                {(form.bio || '').length} / {TUTOR_BIO_MAX_LENGTH}
              </p>
            </div>
          )}
          {isTutor && (
            <div>
              <label className="block text-sm font-medium text-gray-600 mb-1.5">{t('profile.editModal.llaveBreveLabel')}</label>
              <input
                type="text"
                value={form.llave}
                onChange={(e) => setForm({ ...form, llave: e.target.value })}
                className={`w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${focusRing} focus:border-transparent transition`}
              />
              <p className="text-xs text-gray-500 mt-1.5">{t('profile.editModal.llaveBreveHelp')}</p>
            </div>
          )}
        </div>

        {error && (
          <p className="mt-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-3 mt-6">
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setError('');
              try {
                // `onSave` devuelve true, o el mensaje del servidor si falló.
                // Antes devolvía false a secas y el modal se quedaba mudo.
                const result = await onSave(form);
                if (result === true) onClose();
                else setError(typeof result === 'string' && result ? result : t('profile.editModal.saveError'));
              } finally {
                setSaving(false);
              }
            }}
            className={`flex-1 ${saveBtn} py-2.5 rounded-xl text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {saving ? t('profile.security.saving') : t('profile.editModal.save')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-semibold transition disabled:opacity-60"
          >
            {t('profile.editModal.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Change Password Modal ─────────────────────────────────────────────────────

function ChangePasswordModal({ open, onClose, t, isTutor = false }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setForm({ current: '', next: '', confirm: '' });
    setShow({ current: false, next: false, confirm: false });
    setError('');
    setSuccess(false);
    setSaving(false);
  };

  const handleClose = () => { reset(); onClose(); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.current || !form.next || !form.confirm) { setError(t('profile.security.errorEmpty')); return; }
    if (form.next.length < PASSWORD_MIN_LENGTH) { setError(t('profile.security.errorMinLength')); return; }
    if (form.next !== form.confirm) { setError(t('profile.security.errorMismatch')); return; }

    setSaving(true);
    try {
      await AuthService.changePassword(form.current, form.next);
      setSuccess(true);
      setTimeout(handleClose, 2000);
    } catch (err) {
      const msg = err.message || '';
      if (msg === 'CURRENT_PASSWORD_INCORRECT') {
        setError(t('profile.security.errorWrongPassword'));
      } else if (msg === 'PASSWORD_NOT_SET') {
        setError(t('profile.security.errorNoPassword'));
      } else if (msg === 'RATE_LIMITED') {
        setError(t('profile.security.errorTooMany'));
      } else {
        setError(t('profile.security.errorGeneric'));
      }
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const focusRing = isTutor ? 'focus:ring-blue-400' : 'focus:ring-orange-400';
  const submitBtn = isTutor
    ? 'bg-[var(--calico-blue-tutor)] hover:bg-[var(--calico-blue-tutor-dark)] disabled:opacity-60 text-white'
    : 'bg-[var(--calico-orange)] hover:bg-[var(--calico-orange-strong)] disabled:opacity-60 text-[var(--calico-on-orange)]';
  const lockWrap = isTutor ? 'bg-blue-100' : 'bg-orange-100';
  const lockIcon = isTutor ? 'text-[var(--calico-blue-tutor)]' : 'text-orange-600';

  const PasswordField = ({ field, label, placeholder }) => (
    <div>
      <label className="block text-sm font-medium text-gray-600 mb-1.5">{label}</label>
      <div className="relative">
        <input
          type={show[field] ? 'text' : 'password'}
          value={form[field]}
          onChange={(e) => setForm({ ...form, [field]: e.target.value })}
          className={`w-full px-3.5 py-2.5 pr-10 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${focusRing} focus:border-transparent transition`}
          placeholder={placeholder}
        />
        <button
          type="button"
          onClick={() => setShow({ ...show, [field]: !show[field] })}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
        >
          {show[field] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-label={t('profile.security.changePassword')} className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className={`p-1.5 ${lockWrap} rounded-lg`}>
              <Lock className={`w-4 h-4 ${lockIcon}`} />
            </div>
            <h2 className="text-lg font-semibold text-gray-800">{t('profile.security.changePassword')}</h2>
          </div>
          <button onClick={handleClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        {success ? (
          <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
            <p className="text-green-700 font-medium text-sm">{t('profile.security.success')}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                <p className="text-red-600 text-sm">{error}</p>
              </div>
            )}
            <PasswordField field="current" label={t('profile.security.currentPassword')} placeholder={t('profile.security.currentPasswordPlaceholder')} />
            <PasswordField field="next" label={t('profile.security.newPassword')} placeholder={t('profile.security.newPasswordPlaceholder')} />
            <PasswordField field="confirm" label={t('profile.security.confirmPassword')} placeholder={t('profile.security.confirmPasswordPlaceholder')} />
            <div className="flex gap-3 mt-6">
              <button
                type="submit"
                disabled={saving}
                className={`flex-1 ${submitBtn} py-2.5 rounded-xl text-sm font-semibold transition`}
              >
                {saving ? t('profile.security.saving') : t('profile.security.save')}
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-semibold transition"
              >
                {t('profile.editModal.cancel')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}


// ─── Student stat card ────────────────────────────────────────────────────────

function StatCard({ icon: Icon, value, label }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm px-3 py-4 sm:px-4 sm:py-5 flex flex-col items-center text-center">
      <div className="p-2 bg-orange-50 rounded-xl mb-2">
        <Icon className="w-4 h-4 text-[var(--calico-orange-text)]" />
      </div>
      <p className="text-xl sm:text-2xl font-bold text-gray-900 leading-none">{value}</p>
      <p className="text-[11px] sm:text-xs text-gray-500 mt-1 leading-tight">{label}</p>
    </div>
  );
}

// ─── Next session row ─────────────────────────────────────────────────────────

function formatNextSessionWhen(dateStr, locale, t) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sessionDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const localeStr = locale === 'en' ? 'en-US' : 'es-ES';

  let dayText;
  if (sessionDate.getTime() === today.getTime()) {
    dayText = t('tutoringSummary.today');
  } else if (sessionDate.getTime() === today.getTime() + 86400000) {
    dayText = t('tutoringSummary.tomorrow');
  } else {
    dayText = date.toLocaleDateString(localeStr, { weekday: 'long', day: 'numeric', month: 'short' });
  }

  const timeText = date.toLocaleTimeString(localeStr, { hour: '2-digit', minute: '2-digit' });
  const endTime = new Date(date.getTime() + 60 * 60 * 1000);
  const endTimeText = endTime.toLocaleTimeString(localeStr, { hour: '2-digit', minute: '2-digit' });
  return `${dayText} · ${timeText} – ${endTimeText}`;
}

// ─── Main Profile Component ────────────────────────────────────────────────────

const Profile = () => {
  const router = useRouter();
  const { user, loading: authLoading, logout, refreshUserData, setUserField } = useAuth();
  const { t, locale } = useI18n();

  // Local override for fields the user edits in-session
  const [localData, setLocalData] = useState(null);
  const [activeRole, setActiveRole] = useState('student');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [studentSessions, setStudentSessions] = useState([]);
  const [studentSessionsLoading, setStudentSessionsLoading] = useState(true);
  const [myStudentRating, setMyStudentRating] = useState(null);
  const [availabilityStatus, setAvailabilityStatus] = useState(null);
  // Re-scan once the user resolves and the role swap remounts the cards.
  // `studentSessionsLoading` is in the deps so the observer re-scans once the
  // student fetch resolves — the "subjects chips" card is conditional on
  // `!loading && subjects.length > 0` and only mounts after the data arrives.
  //
  // `authLoading` es imprescindible: guardar el perfil llama a
  // `refreshUserData()`, que pone el contexto en loading y hace que este
  // componente devuelva el spinner (más abajo), desmontando TODO el árbol.
  // Al volver, los `[data-reveal]` renacen con `opacity: 0` y, si el efecto no
  // se re-ejecuta, el observer se queda apuntando a los nodos ya destruidos:
  // la página quedaba en blanco de forma permanente tras cada guardado.
  const containerRef = useScrollReveal([user?.isLoggedIn, activeRole, studentSessionsLoading, authLoading]);

  // Redirect if not logged in
  useEffect(() => {
    if (!authLoading && (!user || !user.isLoggedIn)) {
      router.push(routes.LANDING);
    }
  }, [authLoading, user, router]);

  // Sync role from localStorage once
  useEffect(() => {
    if (!user?.isLoggedIn) return;
    const saved = typeof window !== 'undefined' ? localStorage.getItem('rol') : null;
    if (user.isTutor && saved === 'tutor') setActiveRole('tutor');
    else setActiveRole('student');
  }, [user?.isLoggedIn, user?.isTutor]);

  // Arriving from the tutor home notice (#sobre-mi): open the edit form so the
  // tutor can write their description right away. Once per visit.
  const aboutAnchorHandled = useRef(false);
  useEffect(() => {
    if (aboutAnchorHandled.current || activeRole !== 'tutor') return;
    if (window.location.hash !== `#${routes.TUTOR_ABOUT_ANCHOR}`) return;
    // State changes in the timer callback, never synchronously in the effect
    // body (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => {
      aboutAnchorHandled.current = true;
      setEditModalOpen(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [activeRole]);

  // Fetch student sessions to power stats + next session + subjects chips
  useEffect(() => {
    if (!user?.uid || activeRole !== 'student') {
      setStudentSessionsLoading(false);
      return;
    }
    let cancelled = false;
    setStudentSessionsLoading(true);
    TutoringSessionService.getStudentSessions()
      .then((list) => {
        if (cancelled) return;
        setStudentSessions(Array.isArray(list) ? list : []);
      })
      .catch(() => { if (!cancelled) setStudentSessions([]); })
      .finally(() => { if (!cancelled) setStudentSessionsLoading(false); });
    return () => { cancelled = true; };
  }, [user?.uid, activeRole]);

  // Own rating as a student (tutor→student reviews; number only, never comments)
  useEffect(() => {
    if (!user?.uid || activeRole !== 'student') return;
    let cancelled = false;
    TutoringSessionService.getMyStudentRating()
      .then((rating) => { if (!cancelled) setMyStudentRating(rating); })
      .catch(() => { if (!cancelled) setMyStudentRating(null); });
    return () => { cancelled = true; };
  }, [user?.uid, activeRole]);

  // Semáforo de disponibilidad propio: responde de un vistazo "¿estoy activo
  // y recibiendo tutorías?". Solo aplica en modo tutor.
  // El badge solo se pinta bajo `isTutor`, así que no hace falta limpiar el
  // estado al salir del modo tutor: hacerlo de forma síncrona dentro del efecto
  // provocaría un render en cascada (react-hooks/set-state-in-effect).
  // Se consulta siempre que el usuario sea tutor (no solo en modo tutor): el
  // aviso "tu perfil no aparece para los estudiantes" debe verse también si
  // entra al perfil en modo estudiante, que es el modo por defecto al loguearse.
  useEffect(() => {
    if (!user?.uid || !user?.isTutor) return;

    let cancelled = false;
    AvailabilityService.getMyAvailabilityStatus()
      .then((status) => { if (!cancelled) setAvailabilityStatus(status); })
      .catch(() => { if (!cancelled) setAvailabilityStatus(null); });
    return () => { cancelled = true; };
  }, [user?.uid, user?.isTutor]);

  // Sin foto el tutor no aparece en las búsquedas (F9.3): al subirla o
  // quitarla, el aviso de arriba se vuelve a calcular en el servidor, y el
  // banner del panel de tutor se entera por el mismo evento que el horario.
  const refreshAvailabilityStatus = useCallback(() => {
    if (!user?.isTutor) return;
    AvailabilityService.getMyAvailabilityStatus()
      .then((status) => setAvailabilityStatus(status))
      .catch(() => {});
    window.dispatchEvent(new Event('availability-updated'));
  }, [user?.isTutor]);

  const studentDerived = useMemo(() => {
    const completed = studentSessions.filter((s) => s.status === 'Completed');
    const subjects = Array.from(new Set(
      studentSessions
        .filter((s) => s.status !== 'Canceled' && s.status !== 'Rejected')
        .map((s) => s.course?.name)
        .filter(Boolean),
    ));
    const now = Date.now();
    const nextSession = studentSessions
      .filter((s) => (s.status === 'Accepted' || s.status === 'Pending')
        && s.startTimestamp && new Date(s.startTimestamp).getTime() > now)
      .sort((a, b) => new Date(a.startTimestamp) - new Date(b.startTimestamp))[0] || null;

    return {
      sessionsTaken: completed.length,
      subjects,
      nextSession,
    };
  }, [studentSessions]);

  // Display data: prefer local edits, fall back to context
  const displayData = localData ?? {
    name: user?.name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    bio: activeRole === 'tutor' ? (user?.tutorProfile?.bio || '') : '',
    llave: activeRole === 'tutor' ? (user?.tutorProfile?.llave || '') : '',
    profilePictureUrl: user?.profilePictureUrl || null,
    careerName: user?.career?.name || null,
  };

  const handleSaveProfile = useCallback(async (formData) => {
    if (!user?.uid) return false;
    try {
      // Always update user profile (name, phone)
      const userUpdatePromise = UserService.updateUser(user.uid, {
        name: formData.name,
        phoneNumber: formData.phone,
      });

      // Only update bio for tutors (students don't have bio)
      let bioUpdatePromise = Promise.resolve({ success: true });
      if (activeRole === 'tutor') {
        // `authFetch` solo adjunta el Bearer si hay token. Interpolarlo a pelo
        // mandaba la cabecera literal `Bearer null` cuando localStorage estaba
        // vacío, y la cabecera gana a la cookie de sesión en `extractToken`:
        // el servidor rechazaba con "Invalid token" una sesión que era válida.
        bioUpdatePromise = authFetch('/api/tutor/profile', {
          method: 'PUT',
          body: JSON.stringify({
            bio: formData.bio,
            llave: formData.llave?.trim() ? formData.llave : null,
          }),
        }).then(({ status, data }) => {
          // El 401 trae jerga interna ("Invalid token"/"Token expired") que no
          // le dice nada al tutor; se traduce a una instrucción accionable.
          if (status === 401) {
            return { success: false, error: t('profile.editModal.sessionExpired') };
          }
          return data ?? { success: false };
        });
      }

      const [userResult, bioResult] = await Promise.all([userUpdatePromise, bioUpdatePromise]);

      if (userResult?.success && bioResult?.success) {
        await refreshUserData();
        // Use server state so name, bio, phone, avatar, carrera stay in sync
        setLocalData(null);
        return true;
      }

      // Devolver el mensaje del servidor, no un false mudo: así el modal puede
      // decir "la descripción es demasiado larga" en vez de "error".
      return bioResult?.error || userResult?.error || false;
    } catch (err) {
      console.error('Error saving profile:', err);
      return false;
    }
  }, [user?.uid, activeRole, refreshUserData, t]);

  const handleLogout = async () => {
    try { await logout(); } catch {}
    localStorage.setItem('rol', 'student');
    router.push(routes.LANDING);
  };

  const handleRoleChange = (newRole) => {
    localStorage.setItem('rol', newRole);
    setActiveRole(newRole);
    window.dispatchEvent(new CustomEvent('role-change', { detail: newRole }));
    window.location.href = newRole === 'tutor' ? routes.TUTOR_INICIO : routes.HOME;
  };

  if (authLoading) {
    return (
      <div className="profile-view-canvas profile-view-canvas--student min-h-screen flex items-center justify-center">
        <YarnLoader />
      </div>
    );
  }

  if (!user?.isLoggedIn) return null;

  const isTutor = activeRole === 'tutor';
  const profileCanvasClass =
    activeRole === 'tutor'
      ? 'profile-view-canvas tutor-app-canvas-fill'
      : 'profile-view-canvas profile-view-canvas--student';

  return (
    <div ref={containerRef} className={profileCanvasClass}>
      <div className="page-container !pt-6 sm:!pt-10 !pb-28 md:!pb-10 min-h-[calc(100vh-5rem)]">
        {/* Aviso grande: tutor sin horario publicado → no aparece para los
            estudiantes. Se muestra en ambos modos (estudiante/tutor) para que
            no se lo pierda al entrar al perfil. */}
        {user?.isTutor && isHiddenFromStudents(availabilityStatus) && (
          <HiddenProfileAlert availability={availabilityStatus} className="mb-6" />
        )}
        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-stretch">

          {/* ── Left column: identity card ─────────────────── */}
          <div className="w-full lg:w-96 flex-shrink-0 flex flex-col" data-reveal>
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col flex-1">
              {/* Banner — taller now to balance the larger centered avatar */}
              <div className={isTutor ? 'h-32 lg:h-56 bg-gradient-to-br from-[#003d66] to-[var(--calico-blue-tutor)]' : 'h-32 lg:h-56 bg-gradient-to-br from-[var(--calico-orange)] to-[var(--calico-orange-strong)]'} />

              {/* Centered identity stack — avatar dominates, info flows below */}
              <div className="px-6 pb-8 flex flex-col flex-1 items-center text-center">
                <div id={PROFILE_PHOTO_ANCHOR} className="-mt-20 lg:-mt-24 mb-4 scroll-mt-28">
                  <ProfilePictureUploader
                    name={displayData.name}
                    profilePictureUrl={displayData.profilePictureUrl}
                    isTutor={isTutor}
                    t={t}
                    onUploaded={(newUrl) => {
                      // In-place context update — avoids the full-page
                      // spinner that `refreshUserData()` triggers via
                      // `setLoading(true)`. The backend already confirmed
                      // and returned the new URL, so we don't need to
                      // re-fetch /api/auth/me here. Other components
                      // reading `user.profilePictureUrl` (e.g. the navbar
                      // avatar) update through context propagation.
                      setUserField('profilePictureUrl', newUrl);
                      setLocalData(null);
                      refreshAvailabilityStatus();
                    }}
                    onRemoved={() => {
                      setUserField('profilePictureUrl', null);
                      setLocalData(null);
                      refreshAvailabilityStatus();
                    }}
                  />
                </div>

                <h1 className="text-2xl lg:text-3xl font-bold text-gray-900 leading-tight">
                  {displayData.name || '—'}
                </h1>
                <p className="text-sm text-gray-500 mt-1.5 break-all">{displayData.email}</p>
                {displayData.phone && (
                  <p className="text-sm text-gray-500 mt-0.5">{displayData.phone}</p>
                )}
                {displayData.careerName && (
                  <span
                    className={
                      isTutor
                        ? 'inline-block mt-3 text-xs font-medium bg-blue-100 text-blue-800 px-3 py-1.5 rounded-full'
                        : 'inline-block mt-3 text-xs font-medium bg-amber-100 text-amber-700 px-3 py-1.5 rounded-full'
                    }
                  >
                    {displayData.careerName}
                  </span>
                )}

                {/* Estado de disponibilidad — la señal de "estoy activo y me
                    pueden reservar". Si no llega al mínimo, enlaza a arreglarlo. */}
                {isTutor && availabilityStatus && (
                  <div className="mt-3">
                    {availabilityStatus.status === 'ok' ? (
                      <AvailabilityBadge availability={availabilityStatus} />
                    ) : (
                      <Link
                        href={routes.TUTOR_DISPONIBILIDAD}
                        className="inline-flex items-center gap-1.5 hover:opacity-80 transition"
                      >
                        <AvailabilityBadge availability={availabilityStatus} />
                        <ArrowRight className="w-3.5 h-3.5 text-gray-400" />
                      </Link>
                    )}
                  </div>
                )}

                <button
                  onClick={() => setEditModalOpen(true)}
                  className={
                    isTutor
                      ? 'profile-action-btn mt-5 flex items-center gap-1.5 text-[var(--calico-blue-tutor-dark)] bg-blue-50 hover:bg-blue-100 px-4 py-2 rounded-xl transition'
                      : 'profile-action-btn mt-5 flex items-center gap-1.5 text-orange-600 bg-orange-50 hover:bg-orange-100 px-4 py-2 rounded-xl transition'
                  }
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t('profile.editProfile')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* ── Right column: details ──────────────────────── */}
          <div className="flex-1 min-w-0 flex flex-col gap-4">

            {/* University email: verified quietly; only its owner sees the status here (plan F8.2) */}
            <UniversityEmailCard onBadgeChange={(code) => setUserField('verifiedUniversity', code)} />

            {/* About - Only for tutors */}
            {activeRole === 'tutor' && (
              <div id={routes.TUTOR_ABOUT_ANCHOR} className="bg-white rounded-2xl shadow-sm px-5 py-5 scroll-mt-24" data-reveal style={{ transitionDelay: '0.08s' }}>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-widest">{t('profile.about')}</h2>
                  <Button type="button" variant={displayData.bio ? 'ghost' : 'tutor'} size="sm" onClick={() => setEditModalOpen(true)}>
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    {displayData.bio ? t('profile.aboutEdit') : t('profile.aboutWrite')}
                  </Button>
                </div>
                {displayData.bio ? (
                  <>
                    <p className="text-sm text-gray-600 leading-relaxed mb-3">
                      {displayData.bio}
                    </p>
                    <p className="text-xs text-gray-400 leading-relaxed italic">
                      {t('profile.aboutTutorDescription')}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-gray-400 italic leading-relaxed mb-3">
                      {t('profile.descriptionPlaceholder')}
                    </p>
                    <p className="text-xs text-gray-400 leading-relaxed italic">
                      {t('profile.aboutTutorDescription')}
                    </p>
                  </>
                )}
              </div>
            )}

            {/* How students can book this tutor: read-only, edited in Disponibilidad (plan F8.7) */}
            {activeRole === 'tutor' && <TutorPreferencesCard delay="0.12s" />}

            {/* Student-only: stats row */}
            {activeRole === 'student' && (
              <div className="grid grid-cols-3 gap-3" data-reveal style={{ transitionDelay: '0.08s' }}>
                <StatCard
                  icon={GraduationCap}
                  value={studentSessionsLoading ? '—' : studentDerived.sessionsTaken}
                  label={t('profile.stats.sessionsTaken')}
                />
                <StatCard
                  icon={BookOpen}
                  value={studentSessionsLoading ? '—' : studentDerived.subjects.length}
                  label={t('profile.stats.subjects')}
                />
                <StatCard
                  icon={Star}
                  value={myStudentRating && myStudentRating.count > 0 ? myStudentRating.average.toFixed(1) : '—'}
                  label={t('profile.stats.myRating')}
                />
              </div>
            )}

            {/* Student-only: next session */}
            {activeRole === 'student' && (
              <div className="bg-white rounded-2xl shadow-sm px-5 py-5" data-reveal style={{ transitionDelay: '0.16s' }}>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-orange-50 rounded-lg">
                      <Calendar className="w-4 h-4 text-[var(--calico-orange-text)]" />
                    </div>
                    <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-widest">{t('profile.nextSession.title')}</h2>
                  </div>
                  {studentDerived.nextSession && (
                    <Link href={routes.HOME} className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-1">
                      {t('profile.nextSession.viewAll')}
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
                {studentSessionsLoading ? (
                  <div className="h-16 bg-gray-50 rounded-xl animate-pulse" />
                ) : studentDerived.nextSession ? (
                  <div className="border-l-4 border-orange-400 bg-orange-50/60 rounded-r-xl px-4 py-3">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <p className="font-semibold text-gray-900 text-sm">
                        {studentDerived.nextSession.course?.name || '—'}
                      </p>
                      {studentDerived.nextSession.status === 'Pending' && (
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-700 text-[11px] rounded-full font-medium">
                          {t('tutoringSummary.pendingApproval')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-gray-500 mb-0.5">
                      <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{formatNextSessionWhen(studentDerived.nextSession.startTimestamp, locale, t)}</span>
                    </div>
                    {studentDerived.nextSession.tutor?.name && (
                      <p className="text-xs font-medium text-orange-700">
                        {t('tutoringSummary.tutor')} {studentDerived.nextSession.tutor.name}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-sm text-gray-500">{t('profile.nextSession.empty')}</p>
                    <Link
                      href={routes.SEARCH_TUTORS}
                      className="profile-action-btn flex items-center gap-1.5 text-orange-600 bg-orange-50 hover:bg-orange-100 px-3 py-1.5 rounded-xl transition flex-shrink-0"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>{t('profile.nextSession.findTutor')}</span>
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Student-only: subjects chips */}
            {activeRole === 'student' && !studentSessionsLoading && studentDerived.subjects.length > 0 && (
              <div className="bg-white rounded-2xl shadow-sm px-5 py-5" data-reveal style={{ transitionDelay: '0.24s' }}>
                <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-3">{t('profile.subjectsTaken')}</h2>
                <div className="flex flex-wrap gap-2">
                  {studentDerived.subjects.map((name) => (
                    <span
                      key={name}
                      className="text-xs font-medium bg-amber-100 text-amber-700 px-3 py-1.5 rounded-full"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Role card */}
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden" data-reveal style={{ transitionDelay: activeRole === 'student' ? '0.32s' : '0.16s' }}>
              {user.isTutor ? (
                <div className="px-6 py-6 lg:py-8 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-800">
                      {activeRole === 'tutor' ? t('profile.changeToStudentMode') : t('profile.changeToTutorMode')}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {activeRole === 'tutor' ? t('profile.tutorModeActive') : t('profile.studentModeActive')}
                    </p>
                  </div>
                  <button
                    onClick={() => handleRoleChange(activeRole === 'tutor' ? 'student' : 'tutor')}
                    className="profile-action-btn flex items-center gap-1.5 text-gray-700 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-xl transition flex-shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{t('profile.changeRole')}</span>
                  </button>
                </div>
              ) : user.tutorApplicationStatus === 'Pending' ? (
                <div className="px-6 py-6 lg:py-8 flex items-center gap-3">
                  <div className="p-2 bg-amber-50 rounded-xl flex-shrink-0">
                    <Clock className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800">{t('profile.tutorApplicationPending')}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{t('profile.tutorApplicationPendingText')}</p>
                  </div>
                </div>
              ) : user.tutorApplicationStatus === 'Rejected' ? (
                <div className="px-6 py-6 lg:py-8 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{t('profile.reapplyAsTutor')}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{t('profile.rejectedApplicationText')}</p>
                  </div>
                  <Link
                    href={routes.APPLY_TUTOR}
                    className="profile-action-btn flex items-center gap-1.5 text-orange-600 bg-orange-50 hover:bg-orange-100 px-3 py-1.5 rounded-xl transition flex-shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>{t('profile.apply')}</span>
                  </Link>
                </div>
              ) : (
                <div className="px-6 py-6 lg:py-8 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-orange-50 rounded-xl flex-shrink-0">
                      <GraduationCap className="w-4 h-4 text-[var(--calico-orange-text)]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800">{t('profile.becomeTutorTitle')}</p>
                      <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">{t('profile.becomeTutorText')}</p>
                    </div>
                  </div>
                  <Link
                    href={routes.APPLY_TUTOR}
                    className="profile-action-btn flex items-center gap-1.5 text-orange-600 bg-orange-50 hover:bg-orange-100 px-3 py-1.5 rounded-xl transition flex-shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>{t('profile.goToForm')}</span>
                  </Link>
                </div>
              )}

              <div className="border-t border-gray-100" />

              {/* Security */}
              <div className="px-6 py-6 lg:py-8 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={isTutor ? 'p-2 bg-blue-50 rounded-xl flex-shrink-0' : 'p-2 bg-orange-50 rounded-xl flex-shrink-0'}>
                    <Shield className={isTutor ? 'w-4 h-4 text-[var(--calico-blue-tutor)]' : 'w-4 h-4 text-[var(--calico-orange-text)]'} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800">{t('profile.security.title')}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{t('profile.security.description')}</p>
                  </div>
                </div>
                <button
                  onClick={() => setPasswordModalOpen(true)}
                  className="profile-action-btn flex items-center gap-1.5 text-gray-700 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-xl transition flex-shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t('profile.security.changePassword')}</span>
                </button>
              </div>

              <div className="border-t border-gray-100" />

              {/* Logout */}
              <div className="px-6 py-5">
                <button
                  onClick={handleLogout}
                  className="profile-action-btn flex items-center gap-2 text-red-500 hover:text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-xl transition w-full justify-center"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {t('profile.logout')}
                </button>
              </div>

            </div>
          </div>
        </div>
      </div>

      <EditProfileModal open={editModalOpen} onClose={() => setEditModalOpen(false)} userData={displayData} onSave={handleSaveProfile} t={t} isTutor={activeRole === 'tutor'} />
      <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} t={t} />
    </div>
  );
};

export default Profile;
