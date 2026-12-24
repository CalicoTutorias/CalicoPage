'use client';

import { Suspense, useState } from 'react';
import { UserSearch } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import AdminTabs, { AdminTabsFallback, useAdminTab } from '../_components/AdminTabs';
import UsersDirectory from './_components/UsersDirectory';
import TutorsList from './_components/TutorsList';
import SemesterRestartPanel from './_components/SemesterRestartPanel';
import CourseRequestsPanel from './_components/CourseRequestsPanel';
import RecruitmentPanel from './_components/RecruitmentPanel';
import TutorFollowUpPanel from './_components/TutorFollowUpPanel';
import { INK, MUTED } from '../eventos/_components/ui';

const PEOPLE_TABS = ['directory', 'tutors', 'requests', 'recruitment', 'followup'];
const TUTOR_STATUSES = ['active', 'suspended'];

/**
 * /home/admin/users — Personas (antes Usuarios y Tutores), en cinco
 * sub-pestañas:
 *   - directory:   todas las cuentas; cada una abre su ficha
 *   - tutors:      tutores activos o suspendidos, con su disponibilidad, y el
 *                  reinicio de semestre (plan F9.8)
 *   - requests:    lo que espera decisión: postulaciones de tutor y materias
 *                  que un tutor ya aprobado pide dictar
 *   - recruitment: materias con estudiantes esperando tutor («Avísame»)
 *   - followup:    rechazos y cancelaciones de cada tutor en el semestre,
 *                  para hablar con él (plan F9.1; solo lectura)
 * Las rutas viejas /home/admin/tutors redirigen aquí (next.config.mjs).
 */
function AdminPeopleView() {
  const { t } = useI18n();
  const [tab, setTab] = useAdminTab(PEOPLE_TABS, 'directory');
  const [tutorStatus, setTutorStatus] = useState('active');
  const [restarts, setRestarts] = useState(0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 min-w-0">
        <div className="p-2 bg-[var(--calico-orange-soft)] rounded-[var(--radius-lg)] shrink-0">
          <UserSearch className="w-5 h-5 text-[var(--calico-orange-text)]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className={`text-lg font-bold ${INK}`}>{t('admin.people.title')}</h2>
          <p className={`text-xs max-w-2xl ${MUTED}`}>{t('admin.people.subtitle')}</p>
        </div>
      </div>

      <AdminTabs
        ariaLabel={t('admin.people.title')}
        active={tab}
        onChange={setTab}
        items={PEOPLE_TABS.map((key) => ({ key, label: t(`admin.people.tabs.${key}`) }))}
      />

      {tab === 'directory' && <UsersDirectory />}

      {tab === 'tutors' && (
        <div className="flex flex-col gap-3">
          <SemesterRestartPanel onRestarted={() => setRestarts((n) => n + 1)} />
          <AdminTabs
            mode="filter"
            size="sm"
            ariaLabel={t('admin.people.tabs.tutors')}
            active={tutorStatus}
            onChange={setTutorStatus}
            items={TUTOR_STATUSES.map((key) => ({ key, label: t(`admin.tutors.tabs.${key}`) }))}
          />
          {/* key: each status is its own list, with its own search and page; a
              semester restart reloads it. */}
          <TutorsList key={`${tutorStatus}-${restarts}`} mode={tutorStatus} />
        </div>
      )}

      {tab === 'requests' && (
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-2">
            <div>
              <h3 className={`text-sm font-bold ${INK}`}>{t('admin.people.requests.applicationsTitle')}</h3>
              <p className={`text-xs ${MUTED}`}>{t('admin.people.requests.applicationsHint')}</p>
            </div>
            <TutorsList mode="pending" />
          </section>
          <CourseRequestsPanel />
        </div>
      )}

      {tab === 'recruitment' && <RecruitmentPanel />}

      {tab === 'followup' && <TutorFollowUpPanel />}
    </div>
  );
}

export default function AdminPeoplePage() {
  return (
    <Suspense fallback={<AdminTabsFallback />}>
      <AdminPeopleView />
    </Suspense>
  );
}
