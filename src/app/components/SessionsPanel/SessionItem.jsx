"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SessionCard } from "@/components/ui/session-card";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import CancellationModal from "../CancellationModal/CancellationModal";
import ReviewModal from "../ReviewModal/ReviewModal";
import { tutorDidNotAnswer } from "@/shared/sessions/tutor-confirmation";
import { sessionAction, sessionPhase, PHASE_BADGE } from "./classifySessions";

/** Who is on the other side, for each role. */
const COUNTERPART = {
  tutor: {
    labelKey: "sessionsPanel.student",
    // First participant = whoever booked; a group shows how many more come.
    name: (session) => {
      const student = session.participants?.[0]?.student;
      const name = student?.name || student?.email || "—";
      const others = (session.participants?.length || 0) - 1;
      return others > 0 ? `${name} +${others}` : name;
    },
  },
  student: {
    labelKey: "sessionsPanel.tutor",
    name: (session) => session.tutor?.name || session.tutor?.email || "—",
  },
};

/**
 * One tutoring session in a list, the same on the homes and in "Mis sesiones":
 * the shared card with the one action of the moment (sessionAction). The rest
 * is in the detail, which `onOpen` shows. `onChanged` runs after an action
 * changed something, so the list reads its sessions again.
 */
export default function SessionItem({ session, role, user, now, answersChange = false, onOpen, onChanged }) {
  const { t, formatDateTime } = useI18n();
  const [dialog, setDialog] = useState(null); // 'refund' | 'rate'

  const phase = sessionPhase(session, now);
  const action = sessionAction(session, { role, userId: user?.uid, answersChange, now });
  const counterpart = COUNTERPART[role];

  const closeDialog = () => {
    setDialog(null);
    onChanged();
  };

  const PRESS = { refund: () => setDialog("refund"), rate: () => setDialog("rate"), answer: onOpen, reschedule: onOpen, detail: onOpen };
  const quiet = action === "rate" || action === "detail";
  const rebook = action === "rebook";
  const unanswered = tutorDidNotAnswer(session);
  let state = session.status === "Rejected" ? "declined" : phase;
  if (unanswered) state = role === "tutor" ? "notAnswered" : "noResponse";

  // Until when the same time can still be taken with another tutor, if they were told so.
  const until = unanswered && session.timeoutOutcome === "Alternatives" && new Date(session.rebookDeadlineAt) > now
    ? formatDateTime(session.rebookDeadlineAt, { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" })
    : null;
  let note;
  if (rebook) {
    if (until) note = t("sessionsPanel.rebookNoteUntil", { until });
    else note = t(unanswered ? "sessionsPanel.rebookNoteNoResponse" : "sessionsPanel.rebookNote");
  }

  let button = null;
  if (action === "join") {
    button = (
      <Button asChild size="sm">
        <a href={session.googleMeetLink} target="_blank" rel="noopener noreferrer">
          <Video aria-hidden="true" />
          {t("sessionsPanel.joinMeet")}
        </a>
      </Button>
    );
  } else if (rebook) {
    button = (
      <Button asChild>
        <Link href={routes.SESSION_REBOOK(session.id)}>
          <CalendarClock aria-hidden="true" />
          {t("sessionsPanel.actions.rebook")}
        </Link>
      </Button>
    );
  } else if (action) {
    button = (
      <Button size="sm" variant={quiet ? "soft" : "primary"} onClick={PRESS[action]}>
        {t(`sessionsPanel.actions.${action}`)}
      </Button>
    );
  }

  return (
    <>
      <SessionCard
        tone={role}
        title={session.course?.name}
        start={session.startTimestamp}
        end={session.endTimestamp}
        person={`${t(counterpart.labelKey)} ${counterpart.name(session)}`}
        status={{ key: PHASE_BADGE[phase], label: t(`sessionsPanel.phase.${state}`) }}
        note={note}
        highlighted={rebook}
        onOpen={onOpen}
        openLabel={t("sessionsPanel.openDetail", { course: session.course?.name || "" })}
        action={button}
      />
      {dialog === "rate" && (
        <ReviewModal session={session} currentUser={{ ...user, id: user.uid }} allowEdit onClose={closeDialog} />
      )}
      {dialog === "refund" && (
        <CancellationModal
          isOpen
          session={session}
          currentUser={user}
          onClose={() => setDialog(null)}
          onCancellationSuccess={closeDialog}
        />
      )}
    </>
  );
}
