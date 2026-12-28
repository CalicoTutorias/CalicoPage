"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,
  TrendingUp,
  Award,
  BarChart3,
  PlusCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { courseDetail } from "@/shared/courses/course-detail";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import { authFetch } from "../../services/authFetch";
// TEMPORAL (2026-11-20): noticias ocultas por decisión de Felipe. Para
// volver a mostrarlas, descomentar este import y el <NewsFeed /> de abajo.
// import NewsFeed from "../NewsFeed/NewsFeed";
import BoxNewCourse from "../BoxNewCourse/BoxNewCourse";
import SessionsPanel from "../SessionsPanel/SessionsPanel";

/**
 * The tutor home of whoever finished the first steps: numbers, sessions, courses
 * and the week. `stats` comes from GET /api/tutor/stats (TutorHome).
 */
export default function TutorDashboard({ stats: tutorStats, loading, afterSessions }) {
  const { t, formatCurrency } = useI18n();
  const [tutorCourses, setTutorCourses] = useState([]);

  // Cursos del tutor, con cuántos tutores ven los estudiantes en cada uno
  useEffect(() => {
    authFetch('/api/tutor/courses?withTutorCount=1')
      .then(({ ok, data }) => {
        if (ok && data?.success) setTutorCourses(data.courses || []);
      })
      .catch(err => console.error('Error loading tutor courses:', err));
  }, []);

  return (
    <>
      {/* Performance Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 sm:mb-8">
        <MetricCard label={t('tutorHome.stats.sessions')} hint={t('tutorHome.stats.scheduled')} value={tutorStats.scheduled} loading={loading} />
        <MetricCard label={t('tutorHome.stats.sessions')} hint={t('tutorHome.stats.held')} value={tutorStats.held} loading={loading} />
        <MetricCard label={t('tutorHome.stats.earnings')} hint={t('tutorHome.stats.total')} value={formatCurrency(tutorStats.totalEarnings, 'COP')} loading={loading} />
        <MetricCard
          label={t('tutorHome.stats.rating')}
          hint={t('tutorHome.stats.average')}
          value={tutorStats.averageRating > 0 ? tutorStats.averageRating.toFixed(1) : null}
          empty={t('tutorHome.stats.noRating')}
          loading={loading}
        />
      </div>

      {/* Today / upcoming / history, each row opens the session detail */}
      <div className="mb-6 sm:mb-8">
        <SessionsPanel role="tutor" />
      </div>

      {afterSessions}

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
          <Button asChild variant="primary">
            <Link href={routes.TUTOR_COURSES}>
              <PlusCircle aria-hidden="true" />
              {t('tutorHome.addCourse')}
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {tutorCourses.length === 0 ? (
            <EmptyState
              className="col-span-full"
              scene="emptyCourses"
              title={t('tutorHome.noCourses')}
              action={(
                <Button asChild variant="soft">
                  <Link href={routes.TUTOR_COURSES}>{t('tutorHome.addFirstCourse')}</Link>
                </Button>
              )}
            />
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
            <Button asChild variant="link"><Link href={routes.TUTOR_COURSES}>{t('tutorHome.viewAll')}</Link></Button>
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
    </>
  );
}
