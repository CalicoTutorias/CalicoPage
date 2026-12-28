"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  Calendar,
  Users,
  DollarSign,
  Star,
  TrendingUp,
  Clock,
  Settings,
  ArrowRight,
  Award,
  Zap,
  BarChart3,
  PlusCircle,
  CheckCircle2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import WelcomeBanner from "../Welcome/Welcome";
// TEMPORAL (2026-11-20): noticias ocultas por decisión de Felipe. Para
// volver a mostrarlas, descomentar este import y el <NewsFeed /> de abajo.
// import NewsFeed from "../NewsFeed/NewsFeed";
import BoxNewCourse from "../BoxNewCourse/BoxNewCourse";
import { courseDetail } from "@/shared/courses/course-detail";
import GoogleCalendarButton from "../GoogleCalendarButton/GoogleCalendarButton";
import SessionsPanel from "../SessionsPanel/SessionsPanel";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { authFetch } from "../../services/authFetch";
import { useAuth } from "../../context/SecureAuthContext";
import PendingRescheduleRequests from "../RescheduleRequest/PendingRescheduleRequests";
import TutorOnboarding from "../TutorOnboarding/TutorOnboarding";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";

export default function TutorHome({ userName }) {
  const { t, formatCurrency } = useI18n();
  const { user } = useAuth();
  const [tutorCourses, setTutorCourses] = useState([]);
  // Figures from GET /api/tutor/stats (tutor-dashboard.service): a session
  // counts as held once it is over, and money is the tutor's share of what the
  // students paid.
  const [tutorStats, setTutorStats] = useState({
    scheduled: 0,
    held: 0,
    totalEarnings: 0,
    weeklySessions: 0,
    weeklyEarnings: 0,
    studentRetention: null,
    averageRating: 0,
  });
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Cursos del tutor, con cuántos tutores ven los estudiantes en cada uno
  useEffect(() => {
    authFetch('/api/tutor/courses?withTutorCount=1')
      .then(({ ok, data }) => {
        if (ok && data?.success) setTutorCourses(data.courses || []);
      })
      .catch(err => console.error('Error loading tutor courses:', err));
  }, []);

  // Stats del tutor usando el nuevo TutoringSessionService (JWT-based, /api/sessions)
  useEffect(() => {
    if (!user?.isLoggedIn) return;
    setLoading(true);

    Promise.all([
      TutoringSessionService.getTutorDashboardStats(),
      authFetch('/api/tutor/profile')
    ])
      .then(([stats, { ok, data }]) => {
        // Obtener rating desde tutor_profiles.review
        const averageRating = (ok && data?.profile?.review) ? parseFloat(data.profile.review) : 0;
        setTutorStats((current) => ({ ...current, ...(stats || {}), averageRating }));
      })
      .catch(err => console.error('Error loading tutor stats:', err))
      .finally(() => setLoading(false));
  }, [user?.isLoggedIn, user?.uid]);

  return (
    <main className="min-h-screen">
      <WelcomeBanner usuario={userName} isTutor />

      <div className="page-container !pt-6 sm:!pt-8 !pb-12 sm:!pb-16">
        {/* Changes of time proposed by students, waiting for an answer (hidden when none). */}
        <PendingRescheduleRequests className="mb-6 sm:mb-8" />

        {/* First steps still missing (hidden while loading and once all are done). */}
        <TutorOnboarding className="mb-6 sm:mb-8" />

        {/* Performance Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 sm:mb-8">
          {[
            { label: t('tutorHome.stats.sessions'), sub: t('tutorHome.stats.scheduled'), value: loading ? null : tutorStats.scheduled, icon: Calendar },
            { label: t('tutorHome.stats.sessions'), sub: t('tutorHome.stats.held'), value: loading ? null : tutorStats.held, icon: Users },
            { label: t('tutorHome.stats.earnings'), sub: t('tutorHome.stats.total'), value: loading ? null : formatCurrency(tutorStats.totalEarnings, 'COP'), icon: DollarSign },
            { label: t('tutorHome.stats.rating'), sub: t('tutorHome.stats.average'), value: loading ? null : (tutorStats.averageRating > 0 ? tutorStats.averageRating.toFixed(1) : t('tutorHome.stats.noRating')), icon: Star },
          ].map(({ label, sub, value, icon: Icon }) => (
            <div key={`${label}-${sub}`} className="rounded-2xl border border-[var(--calico-slate-200)] bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-sm text-[var(--calico-body-muted)]">{label}</p>
                <Icon className="w-5 h-5 flex-shrink-0 text-[var(--calico-blue-tutor)]" aria-hidden="true" />
              </div>
              {value === null ? (
                <div className="w-12 h-8 bg-gray-100 rounded animate-pulse my-1"></div>
              ) : (
                // Money must stay on one line on a phone: "$ 1.420.000" fits at this size.
                <p className="text-xl sm:text-2xl lg:text-3xl font-bold text-[var(--calico-ink)] whitespace-nowrap">{value}</p>
              )}
              <p className="text-xs text-[var(--calico-body-muted)] mt-0.5">{sub}</p>
            </div>
          ))}
        </div>

        {/* Today / upcoming / history, each row opens the session detail */}
        <div className="mb-6 sm:mb-8">
          <SessionsPanel role="tutor" />
        </div>

        {/* News / announcements — after the tutor's own agenda so it informs
            without displacing it. Hidden automatically when there are none.
            TEMPORAL (2026-11-20): oculto por decisión de Felipe; descomentar
            junto con el import de NewsFeed para volver a mostrarlo.
        <div className="mb-6 sm:mb-8">
          <NewsFeed />
        </div>
        */}

        {/* Courses Management */}
        <div className="bg-white rounded-2xl p-5 sm:p-7 border border-[var(--calico-slate-200)] mb-6 sm:mb-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="p-2.5 bg-[var(--calico-blue-tutor)]/10 rounded-xl flex-shrink-0">
                <GraduationCap className="w-5 h-5 text-[var(--calico-blue-tutor)]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-[var(--calico-ink)] break-words">
                  {t('tutorHome.coursesTitle')}
                </h2>
                <p className="text-sm text-gray-500 mt-0.5 break-words">{t('tutorHome.coursesDescription')}</p>
              </div>
            </div>
            <Button asChild variant="tutor" size="lg">
              <Link href={routes.TUTOR_COURSES}>
                <PlusCircle aria-hidden="true" />
                {t('tutorHome.addCourse')}
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {tutorCourses.length === 0 ? (
              <p className="text-sm text-gray-400 col-span-full py-4">
                {t('tutorHome.noCourses')}{" "}
                <Link href={routes.TUTOR_COURSES} className="text-[var(--calico-blue-tutor)] underline">
                  {t('tutorHome.addFirstCourse')}
                </Link>
              </p>
            ) : (
              tutorCourses.slice(0, 6).map(({ course, status }) => (
                <Link
                  key={course.id}
                  href={routes.TUTOR_COURSE_DETAIL(course.id)}
                  className="block"
                >
                  <BoxNewCourse
                    name={course.name}
                    detail={courseDetail(course)}
                    number={course.availableTutorCount}
                    tone="tutor"
                    note={status === 'Paused' ? t('tutorCourses.status.paused') : null}
                  />
                </Link>
              ))
            )}
          </div>

          {tutorCourses.length > 6 && (
            <div className="text-center mt-6">
              <Link
                href={routes.TUTOR_COURSES}
                className="inline-flex items-center gap-2 text-[var(--calico-blue-tutor)] hover:text-[var(--calico-blue-tutor-dark)] font-semibold transition-colors duration-200 text-sm"
              >
                {t('tutorHome.viewAll')}
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </div>

        {/* Performance Insights */}
        <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-2">
          {/* Weekly Performance */}
          <div className="bg-white rounded-2xl p-5 sm:p-7 border border-[var(--calico-slate-200)]">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2.5 bg-[var(--calico-blue-tutor)]/10 rounded-xl flex-shrink-0">
                <BarChart3 className="w-5 h-5 text-[var(--calico-blue-tutor)]" />
              </div>
              <h3 className="text-lg font-bold text-[var(--calico-ink)]">{t('tutorHome.performance.title')}</h3>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex justify-between items-center p-4 bg-gray-50 rounded-xl">
                    <div className="w-32 h-4 bg-gray-200 rounded animate-pulse"></div>
                    <div className="w-12 h-7 bg-gray-200 rounded animate-pulse"></div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between items-center p-4 bg-[var(--tutor-app-bg-base)] rounded-xl">
                  <span className="font-medium text-gray-700 text-sm">{t('tutorHome.performance.weeklySessions')}</span>
                  <span className="text-xl font-bold text-[var(--calico-blue-tutor)]">{tutorStats.weeklySessions}</span>
                </div>

                <div className="flex justify-between items-center p-4 bg-[var(--tutor-app-bg-base)] rounded-xl">
                  <span className="font-medium text-gray-700 text-sm">{t('tutorHome.performance.weeklyEarnings')}</span>
                  <span className="text-xl font-bold text-[var(--calico-blue-tutor)]">
                    {formatCurrency(tutorStats.weeklyEarnings, 'COP')}
                  </span>
                </div>

                <div className="flex justify-between items-center p-4 bg-[var(--tutor-app-bg-base)] rounded-xl">
                  <span className="font-medium text-gray-700 text-sm">{t('tutorHome.performance.studentRetention')}</span>
                  <span className="text-xl font-bold text-[var(--calico-blue-tutor)]">
                    {tutorStats.studentRetention == null ? '—' : `${tutorStats.studentRetention}%`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Achievement Banner */}
          <div className="rounded-2xl bg-[var(--calico-blue-tutor)] p-5 sm:p-7 text-white">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 bg-white/15 rounded-xl flex-shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold">{t('tutorHome.achievement.title')}</h3>
            </div>
            {loading ? (
              <div className="space-y-2">
                <div className="w-full h-3 bg-white/20 rounded animate-pulse"></div>
                <div className="w-3/4 h-3 bg-white/20 rounded animate-pulse"></div>
                <div className="w-1/2 h-3 bg-white/20 rounded animate-pulse mt-4"></div>
              </div>
            ) : (
              <>
                <p className="text-white mb-5 text-sm leading-relaxed">
                  {tutorStats.held > 0
                    ? t(tutorStats.averageRating > 0 ? 'tutorHome.achievement.summary' : 'tutorHome.achievement.summaryNoRating', {
                        count: tutorStats.held,
                        rating: tutorStats.averageRating.toFixed(1),
                      })
                    : t('tutorHome.achievement.empty')}
                </p>
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-white/15 rounded-lg">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <span className="font-semibold text-sm">
                    {tutorStats.held > 0
                      ? t('tutorHome.achievement.heldCount', { count: tutorStats.held })
                      : t('tutorHome.achievement.firstSession')}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="border-t border-[var(--calico-slate-200)]">
        <div className="page-container !py-5 text-center text-sm text-gray-500 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <Link
            href={routes.TERMS_AND_CONDITIONS}
            className="text-[var(--calico-blue-tutor)] hover:text-[var(--calico-blue-tutor-dark)] underline underline-offset-2 font-medium"
          >
            {t('landing.footer.links.termsAndConditions')}
          </Link>
          <span className="text-gray-400" aria-hidden>·</span>
          <Link
            href={routes.PRIVACY_POLICY}
            className="text-[var(--calico-blue-tutor)] hover:text-[var(--calico-blue-tutor-dark)] underline underline-offset-2 font-medium"
          >
            {t('landing.footer.links.privacyPolicy')}
          </Link>
        </div>
      </footer>
    </main>
  );
} 