"use client";

/**
 * The sessions box on the tutor and student homes: Today / Upcoming / History.
 * Each row is a SessionItem: the card opens the session detail and shows the one
 * action of the moment (join, accept, rate…).
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filters";
import { Notice } from "@/components/ui/notice";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { useAuth } from "../../context/SecureAuthContext";
import { useI18n } from "../../../lib/i18n";
import SessionDetailView from "../SessionDetailView/SessionDetailView";
import routes from "../../../routes";
import SessionItem from "./SessionItem";
import { classifySessions } from "./classifySessions";
import { canRebook, tutorDidNotAnswer } from "@/shared/sessions/tutor-confirmation";

const TABS = ["today", "upcoming", "history"];
const VISIBLE_ROWS = 5;
const REFRESH_MS = 60_000;

/** What changes between the two homes. */
const ROLES = {
  tutor: {
    load: () => TutoringSessionService.getTutorSessions(),
    titleKey: "sessionsPanel.title.tutor",
    viewAllHref: routes.TUTOR_MIS_TUTORIAS,
  },
  student: {
    load: () => TutoringSessionService.getStudentSessions(),
    titleKey: "sessionsPanel.title.student",
    viewAllHref: routes.HISTORY,
  },
};

export default function SessionsPanel({ role = "tutor" }) {
  const config = ROLES[role] ?? ROLES.tutor;
  const { t } = useI18n();
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState(null); // chosen once the sessions arrive
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState(null);

  // State is only set in the promise callbacks, never synchronously in the effect.
  const load = useCallback(() => config.load()
    .then((list) => {
      setSessions(Array.isArray(list) ? list : []);
      setError(false);
    })
    .catch(() => setError(true))
    .finally(() => setLoading(false)), [config]);

  useEffect(() => { load(); }, [load]);

  // Keeps "in progress" and the Meet button honest while the page stays open.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  const groups = useMemo(() => classifySessions(sessions, now, user?.uid), [sessions, now, user?.uid]);
  const activeTab = tab ?? (groups.today.length > 0 ? "today" : "upcoming");
  const rows = groups[activeTab].slice(0, VISIBLE_ROWS);
  const hiddenCount = groups[activeTab].length - rows.length;

  // Declined or unanswered by the tutor and still to book again: said here when its card is not in sight.
  const toRebook = sessions.filter((session) => canRebook(session, user?.uid));
  const rebookOutOfSight = toRebook.length > 0 && !rows.some((session) => canRebook(session, user?.uid));

  const closeDetail = () => {
    setSelected(null);
    load(); // a cancellation, a review or new material made in the detail shows up at once
  };

  return (
    <section
      data-tone={role}
      aria-label={t(config.titleKey)}
      className="rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-3)] sm:p-[var(--space-4)]"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[var(--calico-ink)]">{t(config.titleKey)}</h2>
        <Button asChild variant="link">
          <Link href={config.viewAllHref}>{t("sessionsPanel.viewAll")}</Link>
        </Button>
      </div>

      <FilterTabs
        className="mb-4"
        label={t(config.titleKey)}
        value={activeTab}
        onChange={setTab}
        options={TABS.map((name) => ({ value: name, label: t(`sessionsPanel.tabs.${name}`), count: groups[name].length }))}
      />

      {!loading && !error && rebookOutOfSight && (
        <Notice
          kind="warning"
          className="mb-4"
          action={<Button asChild size="sm"><Link href={routes.SESSION_REBOOK(toRebook[0].id)}>{t("sessionsPanel.actions.rebook")}</Link></Button>}
        >
          {t(tutorDidNotAnswer(toRebook[0]) ? "sessionsPanel.rebookNoticeNoResponse" : "sessionsPanel.rebookNotice", { course: toRebook[0].course?.name || "" })}
        </Notice>
      )}

      {loading && (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-[var(--radius-lg)] bg-[var(--calico-slate-100)] motion-reduce:animate-none" />
          ))}
        </div>
      )}

      {!loading && error && (
        <Notice kind="error">{t("sessionsPanel.error")}</Notice>
      )}

      {!loading && !error && rows.length === 0 && (
        <EmptyState
          scene={role === "tutor" ? "emptyTutorSessions" : "emptySessions"}
          title={t(`sessionsPanel.empty.${role}.${activeTab}`)}
        />
      )}

      {!loading && !error && rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((session) => (
            <li key={session.id}>
              <SessionItem
                session={session}
                role={role}
                user={user}
                now={now}
                onOpen={() => setSelected(session)}
                onChanged={load}
              />
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && hiddenCount > 0 && (
        <Button asChild variant="link" className="mt-3">
          <Link href={config.viewAllHref}>{t("sessionsPanel.more", { count: hiddenCount })}</Link>
        </Button>
      )}

      {selected && <SessionDetailView session={selected} isModal onClose={closeDetail} />}
    </section>
  );
}
