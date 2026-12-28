'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { useI18n } from '@/lib/i18n';
import { isHiddenFromStudents } from '@/shared/availability/listing-visibility';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import { HiddenProfileAlert } from '@/app/components/AvailabilityNudgeBanner/AvailabilityNudgeBanner';
import { useAuth } from '@/app/context/SecureAuthContext';
import { authFetch } from '@/app/services/authFetch';
import { AvailabilityService } from '@/app/services/core/AvailabilityService';
import { UserService } from '@/app/services/core/UserService';
import routes from '@/routes';
import AboutMe from './_components/AboutMe';
import ChangePasswordModal from './_components/ChangePasswordModal';
import EditProfileModal from './_components/EditProfileModal';
import { Account, BecomeTutor, PersonalInfo } from './_components/MyAccount';
import ProfileHeader from './_components/ProfileHeader';
import TutorPreferences from './_components/TutorPreferences';
import UpcomingSessions from './_components/UpcomingSessions';
import useProgress from './_lib/useProgress';
import useViewRole from './_lib/useViewRole';

/**
 * "Mi perfil", for a student or a tutor: the header with who they are, then what
 * is going on (next sessions; a tutor's description and settings) and, beside
 * it, their data and account. On a phone, one column in that order.
 */
export default function Profile() {
  const router = useRouter();
  const { t } = useI18n();
  const { user, loading: authLoading, logout, refreshUserData, setUserField } = useAuth();
  const role = useViewRole(Boolean(user?.isTutor));
  const isTutor = role === 'tutor';
  const { loading, failed, sessions, progress, reload, retry } = useProgress(role, user?.uid);
  const [modal, setModal] = useState(null); // 'edit' | 'password'
  const [availability, setAvailability] = useState(null);
  const closeModal = useCallback(() => setModal(null), []);

  useEffect(() => {
    if (!authLoading && !user?.isLoggedIn) router.push(routes.LANDING);
  }, [authLoading, user?.isLoggedIn, router]);

  const loadAvailability = useCallback(() => {
    AvailabilityService.getMyAvailabilityStatus().then(setAvailability).catch(() => {});
  }, []);

  // Asked in both views: a tutor students cannot find is told in either.
  useEffect(() => {
    if (user?.uid && user.isTutor) loadAvailability();
  }, [user?.uid, user?.isTutor, loadAvailability]);

  // Links to one part (#correo-universitario, #sobre-mi, #profile-photo): the
  // browser jumps before that part exists, so the page does it once, when
  // nothing above can still change its height. #sobre-mi also opens the form.
  const arrived = useRef(false);
  const ready = !authLoading && Boolean(user?.isLoggedIn) && !loading;
  useEffect(() => {
    if (!ready || arrived.current) return undefined;
    const timer = setTimeout(() => {
      arrived.current = true;
      const anchor = window.location.hash.slice(1);
      if (!anchor) return;
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
      if (anchor === routes.TUTOR_ABOUT_ANCHOR && isTutor) setModal('edit');
    }, 0);
    return () => clearTimeout(timer);
  }, [ready, isTutor]);

  const changePhoto = (url) => {
    setUserField('profilePictureUrl', url);
    // Without a photo students do not see the tutor: whoever shows it asks again.
    if (!user.isTutor) return;
    loadAvailability();
    window.dispatchEvent(new Event('availability-updated'));
  };

  /** Resolves to true, or to the message of the server. */
  const save = async (form) => {
    try {
      const [saved, tutorSaved] = await Promise.all([
        UserService.updateUser(user.uid, { name: form.name, phoneNumber: form.phone }),
        isTutor
          ? authFetch('/api/tutor/profile', {
            method: 'PUT',
            body: JSON.stringify({ bio: form.bio, llave: form.llave.trim() ? form.llave : null }),
          }).then(({ status, data }) => (
            // The 401 comes with internal words; the person only needs to log in again.
            status === 401 ? { success: false, error: t('profile.editModal.sessionExpired') } : data ?? { success: false }
          ))
          : { success: true },
      ]);
      if (!saved?.success || !tutorSaved.success) return tutorSaved.error || saved?.error || false;
      await refreshUserData();
      return true;
    } catch (err) {
      console.error('Error saving profile:', err);
      return false;
    }
  };

  const leave = async () => {
    try { await logout(); } catch { /* the session ends on this device anyway */ }
    localStorage.setItem('rol', 'student');
    router.push(routes.LANDING);
  };

  const changeRole = (next) => {
    localStorage.setItem('rol', next);
    window.dispatchEvent(new CustomEvent('role-change', { detail: next }));
    window.location.href = next === 'tutor' ? routes.TUTOR_INICIO : routes.HOME;
  };

  if (authLoading) {
    return <div className="grid min-h-screen place-items-center"><YarnLoader /></div>;
  }
  if (!user?.isLoggedIn) return null;

  const edit = () => setModal('edit');

  return (
    <div data-tone={role} className={`profile-view-canvas ${isTutor ? 'tutor-app-canvas-fill' : 'profile-view-canvas--student'}`}>
      <div className="page-container">
        <PageHeader title={t('profile.title')} />
        {user.isTutor && isHiddenFromStudents(availability) && (
          <HiddenProfileAlert availability={availability} className="mb-6" />
        )}
        {/* The space at the end keeps the last row clear of the help button. */}
        <div className="grid items-start gap-[var(--space-3)] pb-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="min-w-0 lg:col-span-2">
            <ProfileHeader
              user={user}
              role={role}
              availability={availability}
              loading={loading}
              progress={progress}
              onEdit={edit}
              onPhotoChange={changePhoto}
            />
          </div>
          <div className="grid min-w-0 gap-[var(--space-3)]">
            <UpcomingSessions
              user={user}
              role={role}
              loading={loading}
              failed={failed}
              sessions={sessions}
              onRetry={retry}
              onChanged={reload}
            />
            {isTutor && <AboutMe bio={user.tutorProfile?.bio} onEdit={edit} />}
            {isTutor && <TutorPreferences />}
            {!user.isTutor && <BecomeTutor status={user.tutorApplicationStatus} />}
          </div>
          <div className="grid min-w-0 gap-[var(--space-3)]">
            <PersonalInfo user={user} role={role} onEdit={edit} />
            <Account
              user={user}
              role={role}
              onChangePassword={() => setModal('password')}
              onRoleChange={changeRole}
              onLogout={leave}
            />
          </div>
        </div>
      </div>

      {modal === 'edit' && (
        <EditProfileModal
          isTutor={isTutor}
          initial={{
            name: user.name || '', phone: user.phone || '',
            bio: user.tutorProfile?.bio || '', llave: user.tutorProfile?.llave || '',
          }}
          onSave={save}
          onClose={closeModal}
        />
      )}
      {modal === 'password' && <ChangePasswordModal onClose={closeModal} />}
    </div>
  );
}
