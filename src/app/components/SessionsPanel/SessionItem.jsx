"use client";

import { useState } from "react";
import { Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SessionCard } from "@/components/ui/session-card";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import { useI18n } from "../../../lib/i18n";
import CancellationModal from "../CancellationModal/CancellationModal";
import ReviewModal from "../ReviewModal/ReviewModal";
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
  const { t } = useI18n();
  const [dialog, setDialog] = useState(null); // 'refund' | 'rate'
  const [accepting, setAccepting] = useState(false);
  const [failed, setFailed] = useState(false);

  const phase = sessionPhase(session, now);
  const action = sessionAction(session, { role, userId: user?.uid, answersChange, now });
  const counterpart = COUNTERPART[role];

  const accept = async () => {
    setAccepting(true);
    setFailed(false);
    const { success } = await TutoringSessionService.acceptSession(session.id);
    setAccepting(false);
    if (success) onChanged();
    else setFailed(true);
  };

  const closeDialog = () => {
    setDialog(null);
    onChanged();
  };

  const PRESS = { refund: () => setDialog("refund"), rate: () => setDialog("rate"), accept, reschedule: onOpen, detail: onOpen };
  const quiet = action === "rate" || action === "detail";

  return (
    <>
      <SessionCard
        tone={role}
        title={session.course?.name}
        start={session.startTimestamp}
        end={session.endTimestamp}
        person={`${t(counterpart.labelKey)} ${counterpart.name(session)}`}
        status={{ key: PHASE_BADGE[phase], label: t(`sessionsPanel.phase.${phase}`) }}
        onOpen={onOpen}
        openLabel={t("sessionsPanel.openDetail", { course: session.course?.name || "" })}
        action={action === "join" ? (
          <Button asChild size="sm">
            <a href={session.googleMeetLink} target="_blank" rel="noopener noreferrer">
              <Video aria-hidden="true" />
              {t("sessionsPanel.joinMeet")}
            </a>
          </Button>
        ) : action && (
          <Button size="sm" variant={quiet ? "soft" : "primary"} loading={accepting} onClick={PRESS[action]}>
            {t(`sessionsPanel.actions.${action}`)}
          </Button>
        )}
      />
      {failed && (
        <p role="alert" className="mt-1 px-4 text-[length:var(--type-caption)] font-medium text-[var(--calico-danger-strong)]">
          {t("sessionsPanel.actions.acceptFailed")}
        </p>
      )}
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
