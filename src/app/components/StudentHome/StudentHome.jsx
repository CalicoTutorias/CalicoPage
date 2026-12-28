"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,
  Calendar,
  Layers,
  TrendingUp,
  Users,
  ArrowRight,
  Award,
  History
} from "lucide-react";
import WelcomeBanner from "../Welcome/Welcome";
// TEMPORAL (2026-11-20): noticias ocultas por decisión de Felipe. Para
// volver a mostrarlas, descomentar este import y el <NewsFeed /> de abajo.
// import NewsFeed from "../NewsFeed/NewsFeed";
import SessionsPanel from "../SessionsPanel/SessionsPanel";
import PendingInvitations from "../GroupSessionPanel/PendingInvitations";
import PendingRescheduleRequests from "../RescheduleRequest/PendingRescheduleRequests";
import StudentEventsSection from "../Events/StudentEventsSection";
import PackageHighlight from "../PackageOffer/PackageHighlight";
import PendingFeedbackPrompt from "../Events/PendingFeedbackPrompt";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { useI18n } from "../../../lib/i18n";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import routes from "../../../routes";


function getAchievementMessage(totalCompleted) {
  if (totalCompleted === 0) {
    return {
      title: "Comienza tu viaje",
      description: "Reserva tu primera sesión de tutoría y da el primer paso hacia el éxito académico.",
    };
  }
  if (totalCompleted <= 3) {
    return {
      title: "Buen comienzo",
      description: `Has completado ${totalCompleted} ${totalCompleted === 1 ? 'sesión' : 'sesiones'}. Sigue así, cada sesión cuenta.`,
    };
  }
  if (totalCompleted <= 10) {
    return {
      title: "Vas por buen camino",
      description: `${totalCompleted} sesiones completadas. Estás construyendo un gran hábito de estudio.`,
    };
  }
  if (totalCompleted <= 24) {
    return {
      title: "Sigues mejorando",
      description: `Has completado ${totalCompleted} sesiones. Mantén el excelente trabajo.`,
    };
  }
  if (totalCompleted <= 50) {
    return {
      title: "Estudiante destacado",
      description: `${totalCompleted} sesiones completadas. Tu dedicación al aprendizaje es admirable.`,
    };
  }
  return {
    title: "Referente del aprendizaje",
    description: `${totalCompleted} sesiones completadas. Eres un ejemplo de constancia y compromiso.`,
  };
}

const QUICK_LINKS = [
  { href: routes.HISTORY, labelKey: "studentHome.quickAccess.history", Icon: History },
  { href: routes.PACKAGES, labelKey: "studentHome.quickAccess.packages", Icon: Layers },
  { href: routes.PROFILE, labelKey: "studentHome.quickAccess.profile", Icon: Users },
];

export default function StudentHome({ userName }) {
  const { t } = useI18n();
  const [stats, setStats] = useState(null);
  const containerRef = useScrollReveal();

  useEffect(() => {
    TutoringSessionService.getMyStats().then(data => {
      if (data) setStats(data);
    });
  }, []);

  return (
    <main ref={containerRef} className="min-h-screen">
      <WelcomeBanner usuario={userName} />

      <div className="page-container !pt-8 !pb-16">
        {/* Invitations to group sessions waiting for an answer (hidden when none). */}
        <PendingInvitations className="mb-6" />

        {/* Changes of time proposed by a tutor, waiting for an answer (hidden when none). */}
        <PendingRescheduleRequests className="mb-6" />

        {/* Today / upcoming / history, each row opens the session detail. */}
        <div className="mb-8" data-reveal>
          <SessionsPanel role="student" />
        </div>

        <StudentEventsSection />

        {/* Hour packages: the discounts and the way to get one. */}
        <PackageHighlight className="mb-8" />

        {/* Quick stats: 1 column on phones, 3 from md up. */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          {[
            { label: t('studentHome.stats.sessionsThisWeek'), value: stats?.sessionsThisWeek, icon: Calendar },
            { label: t('studentHome.stats.activeCourses'), value: stats?.activeCoursesCount, icon: GraduationCap },
            { label: t('studentHome.stats.totalSessions'), value: stats?.totalCompleted, icon: TrendingUp },
          ].map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="flex items-center gap-4 rounded-2xl border border-[var(--calico-slate-200)] bg-white p-5"
            >
              <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-[var(--calico-orange-soft)] flex-shrink-0">
                <Icon className="w-5 h-5 text-[var(--calico-orange-text)]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-2xl font-bold text-[var(--calico-ink)] leading-none">
                  {value !== undefined && value !== null ? value : '—'}
                </p>
                <p className="mt-1 text-sm text-[var(--calico-body-muted)]">{label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* News / announcements — after the student's own agenda so it informs
            without displacing it. Hidden automatically when there are none.
            TEMPORAL (2026-11-20): oculto por decisión de Felipe; descomentar
            junto con el import de NewsFeed para volver a mostrarlo.
        <div className="mb-8" data-reveal style={{ transitionDelay: '0.2s' }}>
          <NewsFeed />
        </div>
        */}

        <nav aria-label={t('studentHome.quickAccess.title')} className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          {QUICK_LINKS.map(({ href, labelKey, Icon }) => (
            <Link
              key={href}
              href={href}
              className="group flex items-center gap-3 rounded-2xl border border-[var(--calico-slate-200)] bg-white p-4 text-sm font-semibold text-[var(--calico-ink)] transition-colors hover:border-[color:var(--calico-orange)]"
            >
              <Icon className="w-5 h-5 text-[var(--calico-orange-text)]" aria-hidden="true" />
              <span className="flex-1">{t(labelKey)}</span>
              <ArrowRight className="w-4 h-4 text-[var(--calico-slate-400)] group-hover:text-[var(--calico-orange-text)]" aria-hidden="true" />
            </Link>
          ))}
        </nav>

        {/* Achievement Banner */}
        {stats !== null && stats.totalCompleted > 0 && (() => {
          const achievement = getAchievementMessage(stats.totalCompleted);
          return (
            <div className="flex items-center gap-4 rounded-2xl bg-[var(--calico-orange-soft)] p-5">
              <Award className="w-7 h-7 flex-shrink-0 text-[var(--calico-orange-text)]" aria-hidden="true" />
              <div>
                <h3 className="text-lg font-bold text-[var(--calico-ink)]">{achievement.title}</h3>
                <p className="text-sm text-[var(--calico-body-muted)]">{achievement.description}</p>
              </div>
            </div>
          );
        })()}
      </div>

      <footer className="border-t border-[var(--calico-slate-200)]">
        <div className="page-container !py-5 text-center text-sm text-gray-500 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <Link
            href={routes.TERMS_AND_CONDITIONS}
            className="text-[var(--calico-orange-text)] hover:text-[var(--calico-orange-text-hover)] underline underline-offset-2 font-medium"
          >
            {t('landing.footer.links.termsAndConditions')}
          </Link>
          <span className="text-gray-400" aria-hidden>·</span>
          <Link
            href={routes.PRIVACY_POLICY}
            className="text-[var(--calico-orange-text)] hover:text-[var(--calico-orange-text-hover)] underline underline-offset-2 font-medium"
          >
            {t('landing.footer.links.privacyPolicy')}
          </Link>
        </div>
      </footer>

      <PendingFeedbackPrompt />
    </main>
  );
} 