"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterSelect, FilterTabs } from "@/components/ui/filters";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { countKey } from "@/shared/utils/event-format";
import { useAuth } from "../../context/SecureAuthContext";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import YarnLoader from "../BrandMotion/YarnLoader";
import EventItem from "../Events/EventItem";
import SessionDetailView from "../SessionDetailView/SessionDetailView";
import SessionItem from "../SessionsPanel/SessionItem";
import { sessionAction } from "../SessionsPanel/classifySessions";
import { TABS, applyFilters, courseOptions, filtersQuery, itemsOfTab, readFilters, toItems } from "./listItems";
import useMySessions from "./useMySessions";

const NS = "studentHistory";
const REFRESH_MS = 60_000;
const NO_FILTERS = { type: "all", course: "", from: "", to: "" };

/** What changes with the role, besides the data, the colour and the actions. */
const ROLES = {
  student: { scene: "emptyHistory", next: { href: routes.SEARCH_TUTORS, labelKey: `${NS}.empty.book` } },
  tutor: { scene: "emptyTutorSessions", next: { href: routes.TUTOR_DISPONIBILIDAD, labelKey: `${NS}.empty.availability` } },
};

function DateField({ label, ...props }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[length:var(--type-caption)] font-semibold text-[var(--calico-body-muted)]">
      {label}
      <Input
        type="date"
        className="h-11 rounded-[var(--radius-md)] border-[var(--calico-slate-300)] bg-[var(--card)] font-medium text-[var(--calico-ink)]"
        {...props}
      />
    </label>
  );
}

/**
 * "Mis sesiones": the tutoring sessions and events of a student or a tutor,
 * coming, past and canceled. Each one shows its most pressing action and opens
 * its detail, where everything else is. The tab and the filters are in the
 * address, so it can be shared and going back keeps them.
 */
export default function MySessions({ role }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const { loading, sessions, events, answersChange, failed, reload } = useMySessions(role);
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState(null);

  // Keeps the states and the join button honest while the page stays open.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  const items = useMemo(() => toItems({ sessions, events }, now, user?.uid), [sessions, events, now, user?.uid]);
  const courses = useMemo(() => courseOptions(items), [items]);
  const inAddress = readFilters(searchParams);
  // A subject that is not in the list (an old link) would hide everything without saying why.
  const filters = courses.some((c) => c.value === inAddress.course) ? inAddress : { ...inAddress, course: "" };
  const filtered = applyFilters(items, filters);
  const rows = itemsOfTab(filtered, filters.tab);
  const hasFilters = filters.type !== "all" || Boolean(filters.course || filters.from || filters.to);

  // The History API updates useSearchParams without asking the server for the page again.
  const change = (next) => {
    window.history.replaceState(null, "", `${window.location.pathname}${filtersQuery({ ...filters, ...next })}`);
  };

  const anyFailed = failed.sessions || failed.events;
  const refunds = role === "student"
    ? sessions.filter((session) => sessionAction(session, { role, userId: user?.uid, now }) === "refund").length
    : 0;

  const closeDetail = () => {
    setSelected(null);
    reload(); // a cancellation, a review or a new time made in the detail shows up at once
  };

  const clear = <Button variant="secondary" onClick={() => change(NO_FILTERS)}>{t("common.clearFilters")}</Button>;
  const next = ROLES[role].next;

  return (
    <div className="page-container" data-tone={role}>
      <PageHeader title={t(`${NS}.title`)} subtitle={t(`${NS}.subtitle.${role}`)} />

      {loading ? (
        <div className="flex justify-center py-[var(--space-6)]"><YarnLoader label={t(`${NS}.loading`)} tone={role} /></div>
      ) : (
        <>
          {anyFailed && (
            <Notice
              kind="error"
              className="mb-[var(--space-3)]"
              action={<Button size="sm" variant="secondary" onClick={reload}>{t("common.retry")}</Button>}
            >
              {t(`${NS}.loadError.${failed.sessions && failed.events ? "both" : failed.sessions ? "sessions" : "events"}`)}
            </Notice>
          )}
          {!anyFailed && refunds > 0 && filters.tab !== "canceled" && (
            <Notice
              kind="warning"
              className="mb-[var(--space-3)]"
              action={(
                <Button size="sm" variant="secondary" onClick={() => change({ ...NO_FILTERS, tab: "canceled" })}>
                  {t(`${NS}.refundNoticeAction`)}
                </Button>
              )}
            >
              {t(countKey(`${NS}.refundNotice`, refunds), { count: refunds })}
            </Notice>
          )}

          <FilterTabs
            label={t(`${NS}.tabs.label`)}
            value={filters.tab}
            onChange={(tab) => change({ tab })}
            options={TABS.map((tab) => ({
              value: tab, label: t(`${NS}.tabs.${tab}`), count: filtered.filter((item) => item.tab === tab).length,
            }))}
          />

          <div
            role="group"
            aria-label={t(`${NS}.filters.label`)}
            className="my-[var(--space-3)] grid grid-cols-2 items-end gap-[var(--space-2)] md:grid-cols-[repeat(4,minmax(0,12rem))_auto] md:justify-start"
          >
            <FilterSelect
              label={t(`${NS}.filters.type`)}
              value={filters.type}
              onChange={(type) => change({ type })}
              options={["all", "sessions", "events"].map((type) => ({ value: type, label: t(`${NS}.filters.${type}`) }))}
            />
            <FilterSelect
              label={t(`${NS}.filters.course`)}
              value={filters.course}
              onChange={(course) => change({ course })}
              options={[{ value: "", label: t(`${NS}.filters.allCourses`) }, ...courses]}
            />
            <DateField label={t(`${NS}.filters.from`)} value={filters.from} max={filters.to || undefined} onChange={(e) => change({ from: e.target.value })} />
            <DateField label={t(`${NS}.filters.to`)} value={filters.to} min={filters.from || undefined} onChange={(e) => change({ to: e.target.value })} />
            {hasFilters && rows.length > 0 && (
              <Button variant="text" className="col-span-2 justify-self-start md:col-span-1" onClick={() => change(NO_FILTERS)}>
                {t("common.clearFilters")}
              </Button>
            )}
          </div>

          {rows.length > 0 ? (
            <ul aria-label={t(`${NS}.listLabel`)} className="flex flex-col gap-2">
              {rows.map((item) => (
                <li key={`${item.kind}-${item.id}`}>
                  {item.kind === "event" ? (
                    <EventItem event={item.event} registration={item.registration} role={role} now={now} />
                  ) : (
                    <SessionItem
                      session={item.session}
                      role={role}
                      user={user}
                      now={now}
                      answersChange={answersChange.has(item.id)}
                      onOpen={() => setSelected(item.session)}
                      onChanged={reload}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : hasFilters ? (
            <EmptyState as="h2" scene="noResults" title={t(`${NS}.empty.filtered`)} action={clear} />
          ) : !anyFailed && (
            <EmptyState
              as="h2"
              scene={ROLES[role].scene}
              title={t(`${NS}.empty.${filters.tab}`)}
              action={filters.tab === "upcoming" && <Button asChild><Link href={next.href}>{t(next.labelKey)}</Link></Button>}
            />
          )}
        </>
      )}

      {selected && <SessionDetailView session={selected} isModal onClose={closeDetail} />}
    </div>
  );
}
