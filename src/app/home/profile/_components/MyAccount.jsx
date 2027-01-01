'use client';

import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import { universityByCode } from '@/shared/universities/universities';
import ProfileSection from './ProfileSection';
import UniversityEmailLine from './UniversityEmailLine';

function Row({ label, value, action, children, ...props }) {
  return (
    <li className="scroll-mt-28 py-[var(--space-2)] first:pt-0 last:pb-0" {...props}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_9rem]">
          <p className="text-[length:var(--type-body-sm)] font-semibold text-[var(--calico-ink)]">{label}</p>
          {value && <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)] [overflow-wrap:anywhere]">{value}</p>}
        </div>
        {action}
      </div>
      {children}
    </li>
  );
}

const List = ({ children }) => <ul className="divide-y divide-[var(--calico-slate-200)]">{children}</ul>;

/** "Información personal": emails, phone and, for a tutor, the key they are paid to. */
export function PersonalInfo({ user, role, onEdit }) {
  const { t } = useI18n();
  const llave = user.tutorProfile?.llave;
  const add = (label) => <Button variant="soft" size="sm" aria-label={label} onClick={onEdit}>{t('profile.account.add')}</Button>;

  return (
    <ProfileSection id="informacion-personal" title={t('profile.account.personal')}>
      <List>
        {/* The link to the university email lands here even when there is nothing left to confirm. */}
        <Row id={routes.UNIVERSITY_EMAIL_ANCHOR} label={t('profile.account.email')} value={user.email}>
          <UniversityEmailLine loginEmail={user.email} university={user.university} verifiedUniversity={user.verifiedUniversity} />
        </Row>
        <Row
          label={t('profile.account.phone')}
          value={user.phone || t('profile.account.noPhone')}
          action={!user.phone && add(t('profile.account.addPhone'))}
        />
        <Row
          label={t('university.choice.name')}
          value={universityByCode(user.university)?.name ?? t(user.university ? 'university.choice.other' : 'university.choice.missing')}
          action={!user.university && add(t('university.choice.add'))}
        />
        {role === 'tutor' && (
          <Row
            label={t('profile.editModal.llaveBreveLabel')}
            value={llave || t('profile.account.noLlave')}
            action={!llave && add(t('profile.account.addLlave'))}
          />
        )}
      </List>
    </ProfileSection>
  );
}

/** For who is not a tutor: how to become one, or how the application goes. */
export function BecomeTutor({ status }) {
  const { t } = useI18n();
  const link = (label) => <Button asChild variant="secondary" size="sm"><Link href={routes.APPLY_TUTOR}>{label}</Link></Button>;

  let row = <Row label={t('profile.becomeTutorTitle')} value={t('profile.becomeTutorText')} action={link(t('profile.goToForm'))} />;
  if (status === 'Pending') row = <Row label={t('profile.tutorApplicationPending')} value={t('profile.tutorApplicationPendingText')} />;
  if (status === 'Rejected') row = <Row label={t('profile.reapplyAsTutor')} value={t('profile.rejectedApplicationText')} action={link(t('profile.apply'))} />;
  return <ProfileSection aria-label={t('profile.becomeTutorTitle')}><List>{row}</List></ProfileSection>;
}

/** "Cuenta": password, the other view for a tutor, and log out. */
export function Account({ user, role, onChangePassword, onRoleChange, onLogout }) {
  const { t } = useI18n();
  const isTutorView = role === 'tutor';

  return (
    <ProfileSection id="cuenta" title={t('profile.account.title')}>
      <List>
        <Row
          label={t('profile.security.title')}
          action={<Button variant="secondary" size="sm" aria-label={t('profile.security.changePassword')} onClick={onChangePassword}>{t('profile.security.change')}</Button>}
        />
        {user.isTutor && (
          <Row
            label={t(isTutorView ? 'profile.tutorModeActive' : 'profile.studentModeActive')}
            action={(
              <Button variant="secondary" size="sm" onClick={() => onRoleChange(isTutorView ? 'student' : 'tutor')}>
                {t(isTutorView ? 'profile.changeToStudentMode' : 'profile.changeToTutorMode')}
              </Button>
            )}
          />
        )}
        <li className="pt-[var(--space-2)]">
          <Button variant="text" size="sm" onClick={onLogout}>
            <LogOut aria-hidden="true" />{t('profile.logout')}
          </Button>
        </li>
      </List>
    </ProfileSection>
  );
}
