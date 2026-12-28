'use client';

import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import ProfileSection from './ProfileSection';
import UniversityEmailLine from './UniversityEmailLine';

function Row({ label, value, action, children, ...props }) {
  return (
    <li className="scroll-mt-28 py-[var(--space-3)] first:pt-0" {...props}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_12rem]">
          <p className="text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)]">{label}</p>
          <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)] [overflow-wrap:anywhere]">{value}</p>
        </div>
        {action}
      </div>
      {children}
    </li>
  );
}

/** The other view for a tutor; for the rest, how to become one and how that goes. */
function RoleRow({ user, role, onRoleChange }) {
  const { t } = useI18n();
  const link = (label) => <Button asChild variant="secondary" size="sm"><Link href={routes.APPLY_TUTOR}>{label}</Link></Button>;

  if (user.isTutor) {
    const other = role === 'tutor' ? 'student' : 'tutor';
    return (
      <Row
        label={t('profile.account.view')}
        value={t(role === 'tutor' ? 'profile.tutorModeActive' : 'profile.studentModeActive')}
        action={(
          <Button variant="secondary" size="sm" onClick={() => onRoleChange(other)}>
            {t(other === 'tutor' ? 'profile.changeToTutorMode' : 'profile.changeToStudentMode')}
          </Button>
        )}
      />
    );
  }
  if (user.tutorApplicationStatus === 'Pending') {
    return <Row label={t('profile.tutorApplicationPending')} value={t('profile.tutorApplicationPendingText')} />;
  }
  if (user.tutorApplicationStatus === 'Rejected') {
    return <Row label={t('profile.reapplyAsTutor')} value={t('profile.rejectedApplicationText')} action={link(t('profile.apply'))} />;
  }
  return <Row label={t('profile.becomeTutorTitle')} value={t('profile.becomeTutorText')} action={link(t('profile.goToForm'))} />;
}

/** "Mi cuenta": emails, phone, payment key, password, view and log out. */
export default function MyAccount({ user, role, onEdit, onChangePassword, onRoleChange, onLogout }) {
  const { t } = useI18n();
  const llave = user.tutorProfile?.llave;

  return (
    <ProfileSection id="mi-cuenta" title={t('profile.account.title')}>
      <ul className="divide-y divide-[var(--calico-slate-200)]">
        {/* The link to the university email lands here even when there is nothing left to confirm. */}
        <Row id={routes.UNIVERSITY_EMAIL_ANCHOR} label={t('profile.account.email')} value={user.email}>
          <UniversityEmailLine loginEmail={user.email} verifiedUniversity={user.verifiedUniversity} />
        </Row>
        <Row
          label={t('profile.account.phone')}
          value={user.phone || t('profile.account.noPhone')}
          action={!user.phone && <Button variant="soft" size="sm" aria-label={t('profile.account.addPhone')} onClick={onEdit}>{t('profile.account.add')}</Button>}
        />
        {role === 'tutor' && (
          <Row
            label={t('profile.editModal.llaveBreveLabel')}
            value={llave || t('profile.account.noLlave')}
            action={!llave && <Button variant="soft" size="sm" aria-label={t('profile.account.addLlave')} onClick={onEdit}>{t('profile.account.add')}</Button>}
          />
        )}
        <Row
          label={t('profile.security.title')}
          value={t('profile.security.description')}
          action={<Button variant="secondary" size="sm" onClick={onChangePassword}>{t('profile.security.changePassword')}</Button>}
        />
        <RoleRow user={user} role={role} onRoleChange={onRoleChange} />
        <li className="pt-[var(--space-3)]">
          <Button variant="text" size="sm" onClick={onLogout}>
            <LogOut aria-hidden="true" />{t('profile.logout')}
          </Button>
        </li>
      </ul>
    </ProfileSection>
  );
}
