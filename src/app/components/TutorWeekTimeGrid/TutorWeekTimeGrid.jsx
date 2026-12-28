"use client";

import { useMemo, useCallback, useState, useEffect } from "react";
import { Trash2, Repeat, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WeekCalendar, minutesToHHMM, startOfWeekSunday } from "@/components/ui/week-calendar";
import { AvailabilityService } from "../../services/core/AvailabilityService";
import "./TutorWeekTimeGrid.css";

function toLocalISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function timeToMinutesSinceMidnightUTC(value) {
  if (value == null) return 0;
  if (typeof value === "string") {
    const m = value.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      const h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      return h * 60 + (Number.isNaN(min) ? 0 : min);
    }
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return 0;
  return dt.getUTCHours() * 60 + dt.getUTCMinutes();
}

function apiTimeToHHMMInput(value) {
  return minutesToHHMM(timeToMinutesSinceMidnightUTC(value));
}

function hhmmInputToMinutes(s) {
  if (!s || typeof s !== "string") return 0;
  const [h, m] = s.split(":").map((n) => parseInt(n, 10));
  if (Number.isNaN(h)) return 0;
  return h * 60 + (Number.isNaN(m) ? 0 : m);
}

function slotStartEndForInput(slot) {
  const st = slot?.startTime;
  const et = slot?.endTime;
  const clean = (x) =>
    typeof x === "string" ? x.slice(0, 5) : apiTimeToHHMMInput(x);
  return { startTime: clean(st), endTime: clean(et) };
}

function blockTimeRangeKey(block) {
  const s = timeToMinutesSinceMidnightUTC(block.startTime);
  const e = timeToMinutesSinceMidnightUTC(block.endTime);
  return `${minutesToHHMM(s)}-${minutesToHHMM(e)}`;
}

function slotTimeRangeKey(slot) {
  return `${slot.startTime || "00:00"}-${slot.endTime || "00:00"}`;
}

function hhmmToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== "string") return 0;
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  if (Number.isNaN(h)) return 0;
  return h * 60 + (Number.isNaN(m) ? 0 : m);
}

export default function TutorWeekTimeGrid({
  anchorDate,
  blocks,
  datedSlots = [],
  locale,
  t,
  onReload,
  /** (dayOfWeek, { startTime, endTime }?) — with hours when clicked or dragged on the grid */
  onAddForDay,
  onSelectDay,
  /** Ocultar título/hint propios cuando el padre (UnifiedAvailability) ya muestra cabecera de columna */
  hideHead = false,
  /**
   * Modo de sincronización con Google Calendar ('available' | 'busy'). En
   * 'busy' los bloques manuales se pintan como base (no se publican solos) y
   * los sincronizados como disponibilidad real de solo lectura.
   */
  syncMode = "available",
}) {
  const weekStart = useMemo(() => startOfWeekSunday(anchorDate), [anchorDate]);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + i);
      return d;
    });
  }, [weekStart]);

  const weekDayISOs = useMemo(() => weekDays.map(toLocalISODate), [weekDays]);

  const dayOptions = useMemo(() => {
    const localeStr = locale === "en" ? "en-US" : "es-ES";
    return [0, 1, 2, 3, 4, 5, 6].map((dow) => {
      const d = new Date(2024, 0, 7 + dow);
      return {
        value: dow,
        label: d.toLocaleDateString(localeStr, { weekday: "long" }),
      };
    });
  }, [locale]);

  const blocksByColumn = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < 7; i++) map.set(i, []);

    for (const b of (blocks || [])) {
      const isRecurring = b.recurring !== false;
      if (isRecurring) {
        // Recurring: place in the matching day-of-week column
        const list = map.get(b.dayOfWeek);
        if (list) list.push(b);
      } else if (b.specificDate) {
        // One-time: place in the column whose date matches specificDate
        const dateStr = typeof b.specificDate === 'string'
          ? b.specificDate.substring(0, 10)
          : new Date(b.specificDate).toISOString().substring(0, 10);
        const colIdx = weekDayISOs.indexOf(dateStr);
        if (colIdx >= 0) map.get(colIdx).push(b);
      }
    }

    for (let i = 0; i < 7; i++) {
      map.get(i).sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
    }
    return map;
  }, [blocks, weekDayISOs]);

  /** Dated slots for visible week, grouped by column index */
  const datedByColumn = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < 7; i++) map.set(i, []);
    const isoSet = new Set(weekDayISOs);
    (datedSlots || []).forEach((slot) => {
      if (!slot?.date || !isoSet.has(slot.date)) return;
      const idx = weekDayISOs.indexOf(slot.date);
      if (idx < 0) return;
      const recurring = blocksByColumn.get(idx) || [];
      const rk = new Set(recurring.map(blockTimeRangeKey));
      if (rk.has(slotTimeRangeKey(slot))) return;
      map.get(idx).push(slot);
    });
    for (let i = 0; i < 7; i++) {
      const list = map.get(i);
      list.sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
    }
    return map;
  }, [datedSlots, weekDayISOs, blocksByColumn]);

  const [editModal, setEditModal] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editDeleting, setEditDeleting] = useState(false);
  const [editError, setEditError] = useState("");

  const openEditRecurringBlock = useCallback((block) => {
    const isRecurring = block.recurring !== false;
    const specificDate = block.specificDate
      ? (typeof block.specificDate === 'string'
          ? block.specificDate.substring(0, 10)
          : new Date(block.specificDate).toISOString().substring(0, 10))
      : "";
    setEditError("");
    setEditModal({
      id:           block.id,
      recurring:    isRecurring,
      dayOfWeek:    block.dayOfWeek,
      specificDate,
      label:        block.label?.trim?.() || "",
      startTime:    apiTimeToHHMMInput(block.startTime),
      endTime:      apiTimeToHHMMInput(block.endTime),
    });
  }, []);

  const openEditDatedSlot = useCallback((slot, dow) => {
    const id = slot?.availabilityBlockId;
    if (!id) return;
    const { startTime, endTime } = slotStartEndForInput(slot);
    const rawLabel = slot.label?.trim?.() || "";
    const titleStr = typeof slot.title === "string" ? slot.title.trim() : "";
    const titleAsLabel =
      titleStr && titleStr !== t("tutorAvailability.defaultSlotTitle")
        ? titleStr
        : "";
    setEditError("");
    setEditModal({
      id,
      dayOfWeek: dow,
      label: rawLabel || titleAsLabel,
      startTime,
      endTime,
    });
  }, [t]);

  const closeEditModal = useCallback(() => {
    if (editSaving || editDeleting) return;
    setEditModal(null);
    setEditError("");
  }, [editSaving, editDeleting]);

  useEffect(() => {
    if (!editModal) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") closeEditModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editModal, closeEditModal]);

  const deleteFromEditModal = useCallback(async () => {
    if (!editModal || editSaving || editDeleting) return;
    setEditDeleting(true);
    setEditError("");
    const r = await AvailabilityService.deleteAvailability(editModal.id);
    setEditDeleting(false);
    if (r.success) {
      setEditModal(null);
      onReload?.();
      return;
    }
    setEditError(r.error || t("tutorAvailability.editSaveError"));
  }, [editModal, editSaving, editDeleting, onReload, t]);

  const submitEditModal = useCallback(async () => {
    if (!editModal) return;
    const sm = hhmmInputToMinutes(editModal.startTime);
    const em = hhmmInputToMinutes(editModal.endTime);
    if (em <= sm) {
      setEditError(t("tutorAvailability.editInvalidTimes"));
      return;
    }
    if (!editModal.recurring && !editModal.specificDate) {
      setEditError("La fecha específica es requerida para bloques de una sola vez.");
      return;
    }
    setEditSaving(true);
    setEditError("");
    const trimmed = editModal.label.trim();
    const updates = {
      startTime:  editModal.startTime,
      endTime:    editModal.endTime,
      label:      trimmed === "" ? null : trimmed,
      recurring:  editModal.recurring,
    };
    if (editModal.recurring) {
      updates.dayOfWeek    = Number(editModal.dayOfWeek);
      updates.specificDate = null;
    } else {
      updates.specificDate = editModal.specificDate || null;
    }
    const res = await AvailabilityService.updateAvailability(editModal.id, updates);
    setEditSaving(false);
    if (res.success) {
      setEditModal(null);
      setEditError("");
      onReload?.();
      return;
    }
    if (res.code === "OVERLAP") {
      setEditError(t("tutorAvailability.editOverlapError"));
    } else {
      setEditError(res.error || t("tutorAvailability.editSaveError"));
    }
  }, [editModal, onReload, t]);

  /** Everything on the grid, the way WeekCalendar draws it. */
  const calendarBlocks = [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
    ...blocksByColumn.get(day).map((block) => {
      const once = block.recurring === false;
      const isSynced = block.source === "calendar_sync";
      // Modo «eventos = ocupado»: los manuales son la base (no se publican
      // solos) y los sincronizados son la disponibilidad real, recalculada en
      // cada sincronización: no se editan a mano, se cambia la base o el
      // calendario de Google.
      const isBase = syncMode === "busy" && !isSynced;
      const isDerived = syncMode === "busy" && isSynced;
      let kind = "weekly";
      let badge = null;
      if (isBase) [kind, badge] = ["base", "baseBlockBadge"];
      else if (isDerived) [kind, badge] = ["published", "publishedBlockBadge"];
      else if (isSynced) [kind, badge] = ["synced", "syncedBlockBadge"];
      else if (once) [kind, badge] = ["once", "onceBlockBadge"];
      return {
        key: `block:${block.id}`,
        day,
        start: timeToMinutesSinceMidnightUTC(block.startTime),
        end: timeToMinutesSinceMidnightUTC(block.endTime),
        kind: once && kind !== "once" ? `${kind}Once` : kind,
        badge: badge && t(`tutorAvailability.${badge}`),
        badgeTitle: isDerived ? t("tutorAvailability.derivedBlockTitle") : undefined,
        label: block.label?.trim?.() || "",
        onEdit: isDerived ? undefined : () => openEditRecurringBlock(block),
        onDelete: isDerived ? undefined : async () => {
          const r = await AvailabilityService.deleteAvailability(block.id);
          if (r.success) onReload?.();
        },
      };
    }),
    ...datedByColumn.get(day).map((slot, index) => {
      const title = String(slot.title ?? "").trim();
      return {
        key: `dated:${slot.id || index}:${slot.date}`,
        day,
        start: hhmmToMinutes(slot.startTime),
        end: hhmmToMinutes(slot.endTime),
        kind: "dated",
        label: slot.label?.trim?.() || (title !== t("tutorAvailability.defaultSlotTitle") ? title : ""),
        onEdit: slot.availabilityBlockId ? () => openEditDatedSlot(slot, day) : undefined,
      };
    }),
  ]);

  return (
    <section className={`tutor-week-time-grid${hideHead ? ' tutor-week-time-grid--embedded' : ''}`} id="weekly-availability-editor">
      {!hideHead && (
        <div className="tutor-week-time-grid__head">
          <h3 className="tutor-week-time-grid__title">{t('tutorAvailability.weeklySectionTitle')}</h3>
          <p className="tutor-week-time-grid__hint">{t('tutorAvailability.weeklySectionHint')}</p>
        </div>
      )}

      <WeekCalendar
        date={anchorDate}
        onDateChange={onSelectDay}
        locale={locale}
        blocks={calendarBlocks}
        onAdd={(day, range) => (range
          ? onAddForDay?.(day, { startTime: minutesToHHMM(range.start), endTime: minutesToHHMM(range.end) })
          : onAddForDay?.(day))}
        labels={{
          previousWeek: t("tutorAvailability.weekPrev"),
          nextWeek: t("tutorAvailability.weekNext"),
          today: t("tutorAvailability.weekToday"),
          add: t("tutorAvailability.addBlockForDay"),
          edit: t("tutorAvailability.editBlockAria"),
          remove: t("tutorAvailability.removeBlock"),
          scrollHint: t("tutorAvailability.weekGridScrollHint"),
        }}
      />

      {editModal ? (
        <div
          className="tutor-week-time-grid__modal-backdrop"
          role="presentation"
          onClick={closeEditModal}
        >
          <div
            className="tutor-week-time-grid__modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tutor-week-edit-block-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 id="tutor-week-edit-block-title" className="tutor-week-time-grid__modal-title">
              {t("tutorAvailability.editBlockTitle")}
            </h4>

            {/* Recurring toggle */}
            <div className="tutor-week-time-grid__modal-field">
              <span>{t("tutorAvailability.editRecurringTypeLabel")}</span>
              <div className="tutor-week-time-grid__modal-toggle">
                <button
                  type="button"
                  className={`tutor-week-time-grid__modal-toggle-btn${editModal.recurring ? ' tutor-week-time-grid__modal-toggle-btn--active' : ''}`}
                  onClick={() => setEditModal((m) => m ? { ...m, recurring: true } : m)}
                  disabled={editSaving || editDeleting}
                >
                  <Repeat size={13} />
                  {t("tutorAvailability.recurringOption")}
                </button>
                <button
                  type="button"
                  className={`tutor-week-time-grid__modal-toggle-btn${!editModal.recurring ? ' tutor-week-time-grid__modal-toggle-btn--active tutor-week-time-grid__modal-toggle-btn--once' : ''}`}
                  onClick={() => setEditModal((m) => m ? { ...m, recurring: false } : m)}
                  disabled={editSaving || editDeleting}
                >
                  <CalendarDays size={13} />
                  {t("tutorAvailability.onceOption")}
                </button>
              </div>
            </div>

            {/* Day selector — condicional */}
            {editModal.recurring ? (
              <label className="tutor-week-time-grid__modal-field">
                <span>{t("tutorAvailability.editDayOfWeekLabel")}</span>
                <select
                  className="tutor-week-time-grid__modal-input"
                  value={editModal.dayOfWeek}
                  onChange={(e) =>
                    setEditModal((m) => m ? { ...m, dayOfWeek: Number(e.target.value) } : m)
                  }
                  disabled={editSaving || editDeleting}
                >
                  {dayOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="tutor-week-time-grid__modal-field">
                <span>{t("tutorAvailability.editSpecificDateLabel")}</span>
                <input
                  type="date"
                  className="tutor-week-time-grid__modal-input"
                  value={editModal.specificDate || ""}
                  onChange={(e) =>
                    setEditModal((m) => m ? { ...m, specificDate: e.target.value } : m)
                  }
                  disabled={editSaving || editDeleting}
                />
              </label>
            )}

            <label className="tutor-week-time-grid__modal-field">
              <span>{t("tutorAvailability.editBlockNameLabel")}</span>
              <input
                type="text"
                className="tutor-week-time-grid__modal-input"
                maxLength={160}
                value={editModal.label}
                placeholder={t("tutorAvailability.editBlockNamePlaceholder")}
                onChange={(e) =>
                  setEditModal((m) => (m ? { ...m, label: e.target.value } : m))
                }
                disabled={editSaving || editDeleting}
              />
            </label>

            <div className="tutor-week-time-grid__modal-row">
              <label className="tutor-week-time-grid__modal-field tutor-week-time-grid__modal-field--half">
                <span>{t("tutorAvailability.startTimeLabel")}</span>
                <input
                  type="time"
                  className="tutor-week-time-grid__modal-input"
                  value={editModal.startTime}
                  onChange={(e) =>
                    setEditModal((m) => (m ? { ...m, startTime: e.target.value } : m))
                  }
                  disabled={editSaving || editDeleting}
                />
              </label>
              <label className="tutor-week-time-grid__modal-field tutor-week-time-grid__modal-field--half">
                <span>{t("tutorAvailability.endTimeLabel")}</span>
                <input
                  type="time"
                  className="tutor-week-time-grid__modal-input"
                  value={editModal.endTime}
                  onChange={(e) =>
                    setEditModal((m) => (m ? { ...m, endTime: e.target.value } : m))
                  }
                  disabled={editSaving || editDeleting}
                />
              </label>
            </div>

            {editError ? (
              <p className="tutor-week-time-grid__modal-error" role="alert">
                {editError}
              </p>
            ) : null}

            <div className="tutor-week-time-grid__modal-actions">
              <Button
                type="button"
                variant="danger"
                onClick={deleteFromEditModal}
                disabled={editSaving || editDeleting}
              >
                <Trash2 size={14} aria-hidden="true" />
                {editDeleting ? t("tutorAvailability.removingBlock") : t("tutorAvailability.removeBlock")}
              </Button>
              <div className="tutor-week-time-grid__modal-actions-main">
                <Button
                  type="button"
                  variant="text"
                  onClick={closeEditModal}
                  disabled={editSaving || editDeleting}
                >
                  {t("tutorAvailability.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={submitEditModal}
                  disabled={editSaving || editDeleting}
                >
                  {editSaving ? t("tutorAvailability.savingEdit") : t("tutorAvailability.save")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
