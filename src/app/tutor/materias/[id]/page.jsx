"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { 
  GraduationCap,
} from "lucide-react";
import { PageHeader, PageTitle } from "@/components/ui/page-header";
import { authFetch } from "@/app/services/authFetch";
import { TutoringSessionService } from "@/app/services/core/TutoringSessionService";
import { useAuth } from "@/app/context/SecureAuthContext";
import { useI18n } from "@/lib/i18n";
import routes from "@/routes";
import { courseDetail } from "@/shared/courses/course-detail";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { STATUS_BADGE } from "@/app/components/SessionsPanel/classifySessions";

export default function TutorCourseDetail() {
  const { t, formatCurrency, formatDate } = useI18n();
  const { user } = useAuth();
  const params = useParams();
  const router = useRouter();
  const courseId = params?.id;

  const [course, setCourse] = useState(null);
  const [sessions, setSessions] = useState([]);
  // Held sessions and earnings of this course, computed on the server
  // (tutor-dashboard.service): sessions carry no price, and no screen marks them Completed.
  const [courseStats, setCourseStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!courseId) return;
    setLoading(true);

    Promise.all([
      authFetch(`/api/tutor/courses/${courseId}`),
      TutoringSessionService.getTutorSessions(),
      TutoringSessionService.getTutorDashboardStats(courseId),
    ])
      .then(([courseRes, allSessions, stats]) => {
        setCourseStats(stats);
        if (courseRes.ok && courseRes.data?.success) {
          setCourse(courseRes.data.course.course);
        }
        const filtered = allSessions.filter(s => s.courseId === courseId);
        setSessions(filtered);
      })
      .catch(err => console.error('Error loading course:', err))
      .finally(() => setLoading(false));
  }, [courseId]);

  const now = new Date();
  const upcomingSessions = sessions.filter(s => new Date(s.startTimestamp) > now);
  const heldCount = courseStats?.held ?? 0;
  const totalEarnings = courseStats?.totalEarnings ?? 0;
  // Whoever booked comes first; a group session shows how many more come.
  const studentLabel = (session) => {
    const student = session.participants?.[0]?.student;
    const name = student?.name || student?.email || "—";
    const others = (session.participants?.length || 0) - 1;
    return others > 0 ? `${name} +${others}` : name;
  };

  if (loading) {
    return (
      <div className="page-container">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/3"></div>
          <div className="h-32 bg-gray-200 rounded"></div>
        </div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="page-container">
        <div className="text-center py-12">
          <GraduationCap className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <PageTitle className="mb-2">{t("tutorCourseDetail.notFound.title")}</PageTitle>
          <p className="text-gray-500 mb-4">{t("tutorCourseDetail.notFound.description")}</p>
          <Button asChild><Link href={routes.TUTOR_COURSES}>{t("tutorCourseDetail.notFound.backLink")}</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <PageHeader
        back={{ href: routes.TUTOR_COURSES }}
        title={course.name}
        subtitle={courseDetail(course) || t("tutorCourseDetail.subtitleFallback")}
      />

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={t("tutorCourseDetail.stats.sessions")} value={sessions.length} />
        <MetricCard label={t("tutorCourseDetail.stats.completed")} value={heldCount} />
        <MetricCard label={t("tutorCourseDetail.stats.upcoming")} value={upcomingSessions.length} />
        <MetricCard label={t("tutorCourseDetail.stats.earnings")} value={formatCurrency(totalEarnings)} />
      </div>

      <div className="bg-white rounded-xl p-6 shadow-md border border-sky-100">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-[var(--calico-ink)]">{t("tutorCourseDetail.recentSessions.title")}</h3>
          <Button asChild variant="link"><Link href={routes.TUTOR_MIS_TUTORIAS}>{t("tutorCourseDetail.recentSessions.viewAll")}</Link></Button>
        </div>

        {sessions.length === 0 ? (
          <EmptyState scene="emptyTutorSessions" title={t("tutorCourseDetail.recentSessions.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-3 px-2 font-semibold text-gray-600">{t("tutorCourseDetail.table.date")}</th>
                  <th className="text-left py-3 px-2 font-semibold text-gray-600">{t("tutorCourseDetail.table.student")}</th>
                  <th className="text-left py-3 px-2 font-semibold text-gray-600">{t("tutorCourseDetail.table.status")}</th>
                  <th className="text-right py-3 px-2 font-semibold text-gray-600">{t("tutorCourseDetail.table.amount")}</th>
                </tr>
              </thead>
              <tbody>
                {sessions.slice(0, 10).map((session) => (
                  <tr key={session.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="py-3 px-2">
                      {formatDate(session.startTimestamp, {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-3 px-2">{studentLabel(session)}</td>
                    <td className="py-3 px-2">
                      <StatusBadge status={STATUS_BADGE[session.status] ?? "pending"}>{t(`studentHistory.status.${session.status}`)}</StatusBadge>
                    </td>
                    <td className="py-3 px-2 text-right font-medium">
                      {formatCurrency(Number(session.payments?.[0]?.amount) || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}