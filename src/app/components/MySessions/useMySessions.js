"use client";

import { useCallback, useEffect, useState } from "react";
import { EventService } from "../../services/core/EventService";
import { SessionRescheduleService } from "../../services/core/SessionRescheduleService";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";

const FAILED = { success: false };

/** Events of each role, as { event, registration? }. */
const loadEvents = {
  student: async () => {
    const res = await EventService.getMyEvents();
    return { success: res?.success, events: (res?.registrations ?? []).map((r) => ({ event: r.event, registration: r })) };
  },
  tutor: async () => {
    const res = await EventService.getTutorEvents();
    return { success: res?.success, events: (res?.events ?? []).map((event) => ({ event })) };
  },
};

/**
 * What "Mis sesiones" lists, from the routes that already exist: sessions,
 * events and the changes of time that wait for the user's answer. If one
 * fails, `failed` says which and the others still show.
 */
export default function useMySessions(role) {
  const [data, setData] = useState({
    loading: true, sessions: [], events: [], answersChange: new Set(), failed: { sessions: false, events: false },
  });

  // Also used after a change: it never goes back to the loader, and a part that
  // fails keeps what it had.
  const load = useCallback(async () => {
    const [sessions, events, changes] = await Promise.all([
      TutoringSessionService.listMine(role).catch(() => FAILED),
      loadEvents[role]().catch(() => FAILED),
      SessionRescheduleService.listMine().catch(() => []),
    ]);
    setData((current) => ({
      loading: false,
      sessions: sessions.success ? sessions.sessions : current.sessions,
      events: events.success ? events.events : current.events,
      answersChange: new Set(changes.map((change) => change.sessionId)),
      failed: { sessions: !sessions.success, events: !events.success },
    }));
  }, [role]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the answers arrive
  useEffect(() => { load(); }, [load]);

  return { ...data, reload: load };
}
