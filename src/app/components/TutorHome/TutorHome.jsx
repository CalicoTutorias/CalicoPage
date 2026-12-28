"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import WelcomeBanner from "../Welcome/Welcome";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { authFetch } from "../../services/authFetch";
import { useAuth } from "../../context/SecureAuthContext";
import { setTutorOnboarding, useTutorSetup } from "../../hooks/useTutorSetup";
import PendingRescheduleRequests from "../RescheduleRequest/PendingRescheduleRequests";
import TutorBioNudge from "../TutorBioNudge/TutorBioNudge";
import TutorOnboarding, { NewStepCard, firstDay } from "../TutorOnboarding/TutorOnboarding";
import { ONBOARDING_STEP, firstStepsState } from "@/shared/tutors/onboarding";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import BookedSessions from "./BookedSessions";
import SetupNotice from "./SetupNotice";
import TutorDashboard from "./TutorDashboard";

const NO_STATS = {
  scheduled: 0,
  held: 0,
  totalEarnings: 0,
  weeklySessions: 0,
  weeklyEarnings: 0,
  studentRetention: null,
  averageRating: 0,
};

const GAP = "mb-6 sm:mb-8";

const isPreviewUrl = () => new URLSearchParams(window.location.search).get("vista") === "primeros-pasos";

/**
 * The tutor home has two states (firstStepsState): while a required first step
 * is missing, the greeting, the sessions already booked and the steps; after
 * that, the numbers, the sessions and the rest.
 *
 * Preview (`routes.TUTOR_FIRST_STEPS_PREVIEW`): an admin sees it as a tutor on
 * their first day. It neither shows nor saves anything of theirs.
 */
export default function TutorHome({ userName }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const uid = user?.isLoggedIn ? user.uid : null;
  const [preview, setPreview] = useState(() => (user?.isAdmin && isPreviewUrl() ? firstDay() : null));
  const setup = useTutorSetup(uid);

  const [sessions, setSessions] = useState(null);
  // Figures from GET /api/tutor/stats (tutor-dashboard.service): a session
  // counts as held once it is over, and money is the tutor's share of what the
  // students paid. Null when they could not be read.
  const [stats, setStats] = useState(null);
  const [averageRating, setAverageRating] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadSessions = useCallback(
    () => TutoringSessionService.getTutorSessions().then(setSessions).catch(() => setSessions([])),
    [],
  );

  useEffect(() => {
    if (!uid) return;
    loadSessions();
    Promise.all([
      TutoringSessionService.getTutorDashboardStats(),
      authFetch("/api/tutor/profile"),
    ])
      .then(([figures, { ok, data }]) => {
        setStats(figures);
        // Obtener rating desde tutor_profiles.review
        setAverageRating(ok && data?.profile?.review ? parseFloat(data.profile.review) : 0);
      })
      .catch((err) => console.error("Error loading tutor stats:", err))
      .finally(() => setLoading(false));
  }, [uid, loadSessions]);

  const onboarding = preview ?? setup.onboarding;
  const state = firstStepsState(onboarding, { held: stats?.held ?? null });
  const inFirstSteps = Boolean(preview) || state.inFirstSteps;
  // Whether a lost schedule is a lapse or a step never done depends on the sessions given.
  const ready = Boolean(preview) || (setup.loaded && !(loading && state.lapsed.length > 0));

  const missing = onboarding?.steps.filter((step) => !step.done).length ?? 0;
  const stepsLine = t(missing === 1 ? "welcome.line.oneStep" : "welcome.line.steps", { count: missing });
  const onlyBioMissing = state.recommended.includes(ONBOARDING_STEP.BIO)
    && !setup.needsAttention;

  return (
    <main className="min-h-screen">
      <WelcomeBanner usuario={userName} isTutor sessions={ready ? sessions : null} line={ready && inFirstSteps ? stepsLine : undefined} />

      <div className="page-container !pt-6 sm:!pt-8 !pb-12 sm:!pb-16">
        {/* Changes of time proposed by students, waiting for an answer (hidden when none). */}
        {!preview && <PendingRescheduleRequests className={GAP} />}

        {!ready && (
          <div aria-hidden="true" className="h-64 animate-pulse rounded-[var(--radius-lg)] bg-[var(--calico-slate-100)] motion-reduce:animate-none" />
        )}

        {ready && inFirstSteps && (
          <>
            {!preview && <BookedSessions className={GAP} sessions={sessions} user={user} onChanged={loadSessions} />}
            <TutorOnboarding
              onboarding={onboarding}
              availability={setup.availability}
              preview={Boolean(preview)}
              onChange={preview ? setPreview : setTutorOnboarding}
            />
          </>
        )}

        {ready && !inFirstSteps && (
          <>
            <SetupNotice
              className={GAP}
              availability={setup.availability}
              lapsed={state.lapsed}
              needsReconnect={Boolean(onboarding?.calendarNeedsReconnect)}
            />
            {state.newSteps.map((id) => <NewStepCard key={id} id={id} className={GAP} onChange={setTutorOnboarding} />)}
            <TutorDashboard
              stats={{ ...NO_STATS, ...stats, averageRating }}
              loading={loading}
              afterSessions={onlyBioMissing && <TutorBioNudge bio="" className={GAP} />}
            />
          </>
        )}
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
