"use client";

import Link from "next/link";
import { ExternalLink, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SessionCard } from "@/components/ui/session-card";
import { countKey, formatEventDate, joinNames } from "@/shared/utils/event-format";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import { canJoinEvent, eventMoment, eventPhase } from "./eventMoment";

const NS = "studentHistory.event";
const BADGE = {
  canceled: { key: "canceled", labelKey: "events.common.canceled" },
  registrationCanceled: { key: "canceled", labelKey: `${NS}.registrationCanceled` },
  rejected: { key: "canceled", labelKey: `${NS}.rejected` },
  ended: { key: "completed", labelKey: "events.common.ended" },
  pending: { key: "pending", labelKey: "events.home.pendingApproval" },
  live: { key: "live", labelKey: "sessionsPanel.phase.live" },
  scheduled: { key: "confirmed", labelKey: `${NS}.scheduled` },
};

/**
 * One event in a list, next to the tutoring sessions: the shared card, which
 * opens the event page. A student gives their `registration` (GET
 * /api/me/events); a tutor's event carries its link, sign-ups and rating.
 */
export default function EventItem({ event, registration, role, now }) {
  const { t, locale } = useI18n();
  const isTutor = role === "tutor";
  const phase = eventPhase(event, registration, now);
  const day = eventMoment(event, now);

  const material = isTutor && event.materialRating?.count > 0
    ? t(countKey("materialRating.summary", event.materialRating.count), {
        average: new Intl.NumberFormat(locale === "en" ? "en-US" : "es-CO", {
          minimumFractionDigits: 1, maximumFractionDigits: 1,
        }).format(event.materialRating.average),
        count: event.materialRating.count,
      })
    : null;
  const tutors = joinNames((event.tutors ?? []).map((tutor) => tutor.name), locale);
  const person = isTutor
    ? [t(countKey("events.tutor.confirmed", event.confirmedCount), { count: event.confirmedCount }), material]
        .filter(Boolean).join(" · ")
    : tutors && t(`${NS}.with`, { names: tutors });

  // While the hour is not fixed the stored one means nothing: only the day is said.
  const place = [
    event.timeTbc && formatEventDate(day.start, locale),
    event.timeTbc && t("events.common.timeTbc", { hours: event.durationHours ?? "" }),
    event.modality === "Virtual" ? t("events.common.virtual") : event.location || t("events.common.inPerson"),
    day.total > 1 && t(`${NS}.day`, { n: day.n, total: day.total }),
  ].filter(Boolean).join(" · ");

  // A canceled event's link is dead. The tutor has theirs at any time, to get ready.
  const tutorLink = isTutor && event.modality === "Virtual" && phase !== "canceled" ? event.meetingUrl || event.whatsappUrl : null;
  const link = isTutor ? tutorLink : registration?.meetingUrl;
  const detail = routes.EVENT_DETAIL(event.slug);

  let action = null;
  if (link && canJoinEvent(event, now)) {
    action = (
      <Button asChild size="sm">
        <a href={link} target="_blank" rel="noopener noreferrer"><Video aria-hidden="true" />{t(`${NS}.join`)}</a>
      </Button>
    );
  } else if (tutorLink) {
    action = (
      <Button asChild size="sm" variant="soft">
        <a href={tutorLink} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t(`${NS}.openLink`)}</a>
      </Button>
    );
  } else if (isTutor) {
    action = <Button asChild size="sm" variant="soft"><Link href={detail}>{t(`${NS}.detail`)}</Link></Button>;
  } else if (registration?.surveyStatus === "pending" && event.status !== "Canceled") {
    action = (
      <Button asChild size="sm" variant="soft">
        <Link href={routes.EVENT_DETAIL(event.slug, { encuesta: 1 })}>{t(`${NS}.rate`)}</Link>
      </Button>
    );
  }

  return (
    <SessionCard
      kind="event"
      tone={role}
      title={event.title}
      start={event.timeTbc ? undefined : day.start}
      end={event.timeTbc ? undefined : day.end}
      person={person}
      place={place}
      status={{ key: BADGE[phase].key, label: t(BADGE[phase].labelKey) }}
      href={detail}
      openLabel={t(`${NS}.open`, { title: event.title })}
      action={action}
    />
  );
}
