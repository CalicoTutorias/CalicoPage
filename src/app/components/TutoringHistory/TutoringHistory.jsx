"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "../../context/SecureAuthContext";
import TutoringHistoryService from "../../services/utils/TutoringHistoryService";
import { TutoringSessionService } from "../../services/core/TutoringSessionService";
import UserService from "../../services/core/UserService";
import "./TutoringHistory.css";
import PageSectionHeader from "../PageSectionHeader/PageSectionHeader";
import PaymentHistory from "../PaymentHistory/PaymentHistory";
import ReviewModal from "../ReviewModal/ReviewModal";
import CancellationModal from "../CancellationModal/CancellationModal";
import { needsRefundMethod } from "@/shared/sessions/cancellation";
import { isChatOpen } from "@/shared/sessions/session-chat";
import routes from "../../../routes";
import SessionAttachments from "./SessionAttachments";
import SessionMaterials from "../SessionMaterials/SessionMaterials";
import { sessionPhase } from "../SessionsPanel/classifySessions";
import { Button } from "@/components/ui/button";
import { useI18n } from "../../../lib/i18n";
import { CalendarDays, CalendarClock, History, GraduationCap, AlertCircle, MessageSquare, Star } from "lucide-react";
import CalicoCat from "@/app/components/BrandMotion/CalicoCat";
import YarnLoader from "@/app/components/BrandMotion/YarnLoader";

function mapApiStatusToPaymentDisplay(status) {
  if (status === "Completed") return "paid";
  if (status === "Pending" || status === "Accepted") return "pending";
  return "regular";
}

function classifySessionPast(session, now) {
  const startRaw = session.scheduledDateTime;
  const start =
    startRaw instanceof Date ? startRaw : startRaw ? new Date(startRaw) : null;
  const st = session.status || "";
  const endRaw = session.endDateTime || session.scheduledEnd;
  const end = endRaw instanceof Date ? endRaw : endRaw ? new Date(endRaw) : null;

  return (
    st === "Completed" ||
    st === "Canceled" ||
    st === "Rejected" ||
    (end && end.getTime() < now.getTime()) ||
    (start && start.getTime() < now.getTime() && st !== "Pending" && st !== "Accepted")
  );
}

const LIST_TABS = ["all", "upcoming", "past", "canceled"];

const TutoringHistory = () => {
  const { user } = useAuth();
  const { t } = useI18n();

  const [sessions, setSessions] = useState([]);
  const [filteredSessions, setFilteredSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  
  const [showModal, setShowModal] = useState(false);
  const [selectedSession, setSelectedSession] = useState(null);
  const [editingReview, setEditingReview] = useState(false);

  // Filtros
  const [dateFilter, setDateFilter] = useState({ startDate: "", endDate: "" });
  const [courseFilter, setCourseFilter] = useState("");
  const [availableCourses, setAvailableCourses] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [paymentsCount, setPaymentsCount] = useState(0);
  const [coursesMap, setCoursesMap] = useState(new Map()); // Mapa de courseId -> nombre del curso
  const [listTab, setListTab] = useState("all");
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelSession, setCancelSession] = useState(null);

  // Función para cargar todos los cursos y crear un mapa
  const loadCourses = async () => {
    try {
      const response = await UserService.getAllCourses();
      if (response.success && Array.isArray(response.courses)) {
        const map = new Map();
        response.courses.forEach((course) => {
          if (typeof course === 'string') {
            map.set(course, course);
          } else {
            const courseId = course.id || course.codigo || course.nombre || course.name;
            const courseName = course.nombre || course.name || course.codigo || courseId;
            if (courseId) {
              map.set(courseId, courseName);
              if (course.codigo && course.codigo !== courseId) {
                map.set(course.codigo, courseName);
              }
            }
          }
        });
        setCoursesMap(map);
      }
    } catch (error) {
      // Silently continue if courses fail to load
    }
  };

  // Función para obtener el nombre del curso
  const getCourseName = useCallback((session) => {
    if (session.course && typeof session.course === "object" && session.course.name) {
      return session.course.name;
    }
    if (typeof session.course === "string") {
      return session.course;
    }
    
    // Si solo existe courseId, buscar el nombre en el mapa
    if (session.courseId) {
      const courseName = coursesMap.get(session.courseId);
      if (courseName) {
        return courseName;
      }
      // Si no se encuentra en el mapa, intentar buscar por diferentes variantes
      for (const [id, name] of coursesMap.entries()) {
        if (id === session.courseId || 
            String(id).toLowerCase() === String(session.courseId).toLowerCase()) {
          return name;
        }
      }
      // Si no se encuentra, devolver el courseId como fallback
      return session.courseId;
    }
    
    // Si no hay ni course ni courseId, devolver un valor por defecto
    return 'Tutoría General';
  }, [coursesMap]);
  
  useEffect(() => {
    if (user?.uid) {
      loadCourses();
      loadTutoringHistory();
    }
  }, [user?.uid]);

  // Actualizar cursos únicos cuando cambie el mapa de cursos
  useEffect(() => {
    if (sessions.length > 0 && coursesMap.size > 0) {
      const uniqueCourses = [...new Set(sessions.map(s => getCourseName(s)))].filter(Boolean);
      setAvailableCourses(uniqueCourses);
    }
  }, [coursesMap, sessions, getCourseName]);

  useEffect(() => {
    applyFilters();
  }, [sessions, dateFilter, courseFilter, getCourseName]);

  const tabFilteredSessions = useMemo(() => {
    const now = new Date();
    return filteredSessions.filter((session) => {
      const isPast = classifySessionPast(session, now);
      if (listTab === "all") return true;
      // Canceled sessions have their own dedicated tab (below) — they must
      // not also match "past", even though classifySessionPast() (shared
      // with the stats cards) still counts them as past for that purpose.
      if (listTab === "past") return isPast && session.status !== "Canceled";
      if (listTab === "upcoming") return !isPast;
      if (listTab === "canceled") return session.status === "Canceled";
      return !isPast;
    });
  }, [filteredSessions, listTab]);

  const sessionStats = useMemo(() => {
    const now = new Date();
    const courses = new Set();
    let upcoming = 0;
    let past = 0;
    let completed = 0;

    for (const session of sessions) {
      const name = getCourseName(session);
      if (name && name !== "Tutoría General") courses.add(name);

      const st = String(session.status || "");
      if (st === "Completed") completed += 1;

      // Canceled sessions have their own dedicated tab — exclude them from
      // both the "past" and "upcoming" counts instead of letting
      // classifySessionPast() (which always treats Canceled as past) inflate
      // the "Pasadas" stat.
      if (st === "Canceled") {
        // counted only in `total`, not in past/upcoming
      } else if (classifySessionPast(session, now)) {
        past += 1;
      } else {
        upcoming += 1;
      }
    }

    return {
      total: sessions.length,
      upcoming,
      past,
      completed,
      coursesCount: courses.size,
    };
  }, [sessions, getCourseName]);

  const loadTutoringHistory = async () => {
    try {
      setLoading(true);
      setError(null);
      let normalized = [];

      // 1. Try to load from localStorage first
      const STORAGE_KEY = 'tutoring_history_cache';
      const cached = localStorage.getItem(STORAGE_KEY);
      const cacheTimestamp = localStorage.getItem(`${STORAGE_KEY}_timestamp`);
      const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes
      const now = Date.now();

      if (cached && cacheTimestamp && now - parseInt(cacheTimestamp) < CACHE_DURATION) {
        try {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            normalized = parsed.map((s) => ({
              ...s,
              scheduledDateTime: s.startTimestamp ? new Date(s.startTimestamp) : null,
              endDateTime: s.endTimestamp ? new Date(s.endTimestamp) : null,
              tutorName: s.tutor?.name || s.tutor?.email || "",
              paymentStatus: mapApiStatusToPaymentDisplay(s.status),
            }));
            setSessions(normalized);
            setFilteredSessions(normalized);
            setPaymentsCount(normalized.filter((s) => s.paymentId).length || 0);
            setLoading(false);
            // Continue fetching fresh data in background
          }
        } catch (e) {
          // Continue if cache parsing fails
        }
      }

      // 2. Fetch fresh data from API with reviews
      try {
        const apiSessions = await TutoringSessionService.getStudentHistory();
          if (Array.isArray(apiSessions) && apiSessions.length > 0) {
          normalized = apiSessions.map((s) => {
            // Robustly parse different timestamp field names that may come from the API
            const startRaw = s.startTimestamp || s.start_timestamp || s.scheduledDateTime || s.scheduled_date_time || s.startDateTime;
            const endRaw = s.endTimestamp || s.end_timestamp || s.endDateTime || s.scheduledEnd || s.scheduled_end || s.endDate;

            const scheduledDateTime = startRaw ? new Date(startRaw) : null;
            const endDateTime = endRaw ? new Date(endRaw) : null;

            return {
              ...s,
              scheduledDateTime,
              endDateTime,
              tutorName: s.tutor?.name || s.tutor?.email || "",
              paymentStatus: mapApiStatusToPaymentDisplay(s.status),
              // Include reviews and pendingReview from the API response
              reviews: s.reviews || [],
              pendingReview: s.pendingReview || null,
            };
          });

          // Save to localStorage
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(apiSessions));
            localStorage.setItem(`${STORAGE_KEY}_timestamp`, Date.now().toString());
          } catch (e) {
            // Silently continue if cache save fails
          }
        }
      } catch (err) {
        // If API fails and we have cached data, keep it
        if (normalized.length === 0) {
          throw err;
        }
      }

      if (normalized.length === 0 && user?.uid) {
        // Fallback to old service for backward compatibility
        const history = await TutoringHistoryService.getStudentTutoringHistory(user.uid);
        const rawSessions = Array.isArray(history?.sessions) ? history.sessions : [];
        normalized = rawSessions.map((s) => ({
          ...s,
          scheduledDateTime:
            s.scheduledDateTime?.toDate?.() ||
            (s.scheduledDateTime ? new Date(s.scheduledDateTime) : null),
          endDateTime:
            s.endDateTime?.toDate?.() ||
            (s.endDateTime ? new Date(s.endDateTime) : null),
          paymentStatus: s.paymentStatus || mapApiStatusToPaymentDisplay(s.status),
        }));
      }

      setSessions(normalized);
      setFilteredSessions(normalized);
      setPaymentsCount(normalized.filter((s) => s.paymentId).length || 0);
    } catch (err) {
      setError(t("studentHistory.errors.loading"));
    } finally {
      setLoading(false);
    }
  };


  const applyFilters = () => {
    let filtered = [...sessions];

    if (dateFilter.startDate || dateFilter.endDate) {
      const startDate = dateFilter.startDate
        ? new Date(dateFilter.startDate)
        : null;
      const endDate = dateFilter.endDate ? new Date(dateFilter.endDate) : null;
      filtered = TutoringHistoryService.filterByDate(filtered, startDate, endDate);
    }

    if (courseFilter.trim() !== "") {
      filtered = filtered.filter((session) => {
        const courseName = getCourseName(session);
        return courseName?.toLowerCase().includes(courseFilter.toLowerCase());
      });
    }

    setFilteredSessions(filtered);
  };

  const clearFilters = () => {
    setDateFilter({ startDate: "", endDate: "" });
    setCourseFilter("");
    setShowSuggestions(false);
    setFilteredSessions(sessions);
  };

  const hasActiveFilters = () =>
    dateFilter.startDate ||
    dateFilter.endDate ||
    (courseFilter && courseFilter.trim() !== "");

  const getCourseSuggestions = () => {
    if (!courseFilter.trim()) return [];
    return availableCourses
      .filter((s) => s.toLowerCase().includes(courseFilter.toLowerCase()))
      .slice(0, 5);
  };

  const handleCourseInputChange = (value) => {
    setCourseFilter(value);
    setShowSuggestions(value.trim().length > 0);
  };

  
  const openModal = (session, { edit = false } = {}) => {
    setSelectedSession(session);
    setEditingReview(edit);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setSelectedSession(null);
    setEditingReview(false);
    // Bust cache so the re-fetch returns the updated review state
    localStorage.removeItem('tutoring_history_cache');
    localStorage.removeItem('tutoring_history_cache_timestamp');
    loadTutoringHistory();
  };


  if (loading) {
    return (
      <div className="tutoring-history-container">
        <div className="loading-state">
          <YarnLoader label={t("studentHistory.loading")} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="tutoring-history-container">
        <div className="error-state">
          <div className="error-icon"></div>
          <h3>{t("studentHistory.errors.title")}</h3>
          <p>{error}</p>
          <button onClick={loadTutoringHistory} className="retry-btn">
            {t("common.retry")}
          </button>
        </div>
      </div>
    );
  }

  
  return (
    <div className="tutoring-history-container">
      <div className="tutoring-history-shell">
        <PageSectionHeader
          title={t("studentHistory.title")}
          subtitle={t("studentHistory.subtitle")}
        />
      </div>

      <div className="history-stats-wrap">
        <div className="history-stats-header">
          <h2 className="history-stats-title">{t("studentHistory.stats.title")}</h2>
        </div>
        <div className="history-stats" role="region" aria-label={t("studentHistory.stats.title")}>
          <div className="history-stat-card">
            <div className="history-stat-card__icon" aria-hidden>
              <CalendarDays size={22} strokeWidth={2} />
            </div>
            <div className="history-stat-card__body">
              <span className="history-stat-card__value">{sessionStats.total}</span>
              <span className="history-stat-card__label">{t("studentHistory.stats.total")}</span>
            </div>
          </div>
          <div className="history-stat-card">
            <div className="history-stat-card__icon" aria-hidden>
              <CalendarClock size={22} strokeWidth={2} />
            </div>
            <div className="history-stat-card__body">
              <span className="history-stat-card__value">{sessionStats.upcoming}</span>
              <span className="history-stat-card__label">{t("studentHistory.stats.upcoming")}</span>
            </div>
          </div>
          <div className="history-stat-card">
            <div className="history-stat-card__icon" aria-hidden>
              <History size={22} strokeWidth={2} />
            </div>
            <div className="history-stat-card__body">
              <span className="history-stat-card__value">{sessionStats.past}</span>
              <span className="history-stat-card__label">{t("studentHistory.stats.past")}</span>
            </div>
          </div>
          <div className="history-stat-card">
            <div className="history-stat-card__icon" aria-hidden>
              <GraduationCap size={22} strokeWidth={2} />
            </div>
            <div className="history-stat-card__body">
              <span className="history-stat-card__value">{sessionStats.coursesCount}</span>
              <span className="history-stat-card__label">{t("studentHistory.stats.courses")}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="tutoring-history-content">
        {/* Filtros */}
        <div className="filters-sidebar">
          <h3 className="filters-title">{t("studentHistory.filters.title")}</h3>

          {/* Buscar materia */}
          <div className="filter-group">
            <label className="filter-label">{t("studentHistory.filters.searchCourse")}</label>
            <div className="course-input-container">
              <input
                type="text"
                value={courseFilter}
                onChange={(e) => handleCourseInputChange(e.target.value)}
                onFocus={() =>
                  setShowSuggestions(courseFilter.trim().length > 0)
                }
                onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                className="course-input"
                placeholder={t("studentHistory.filters.searchCourse") + "..."}
              />
              {showSuggestions && getCourseSuggestions().length > 0 && (
                <div className="suggestions-dropdown">
                  {getCourseSuggestions().map((s, i) => (
                    <div
                      key={i}
                      className="suggestion-item"
                      onClick={() => {
                        setCourseFilter(s);
                        setShowSuggestions(false);
                      }}
                    >
                      {s}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {}
          <div className="filter-group">
            <label className="filter-label">{t("studentHistory.filters.selectDate")}</label>
            <div className="date-inputs">
              <input
                type="date"
                value={dateFilter.startDate}
                onChange={(e) =>
                  setDateFilter((prev) => ({ ...prev, startDate: e.target.value }))
                }
                className="date-input"
              />
              <input
                type="date"
                value={dateFilter.endDate}
                onChange={(e) =>
                  setDateFilter((prev) => ({ ...prev, endDate: e.target.value }))
                }
                className="date-input"
              />
            </div>
          </div>

          {/* The filters apply as you type; the only action left is undoing them. */}
          {hasActiveFilters() && (
            <Button type="button" variant="outline" className="w-full" onClick={clearFilters}>
              {t("common.clearFilters")}
            </Button>
          )}
        </div>

        {/* Resultados */}
        <div className="results-section">
          <h2 className="section-title">{t("studentHistory.table.title")}</h2>

          {/* Tabs para filtrar por estado */}
          <div role="tablist" aria-label={t("studentHistory.title")} className="flex flex-wrap gap-2 mb-5">
            {LIST_TABS.map((name) => (
              <Button
                key={name}
                type="button"
                role="tab"
                size="sm"
                variant={listTab === name ? "cta" : "outline"}
                aria-selected={listTab === name}
                onClick={() => setListTab(name)}
              >
                {t(`studentHistory.tabs.${name}`)}
              </Button>
            ))}
          </div>

          {tabFilteredSessions.length === 0 ? (
            <div className="empty-results">
              <CalicoCat pose="leyendo" />
              <p>{t("studentHistory.table.empty")}</p>
              {hasActiveFilters() && (
                <button onClick={clearFilters} className="clear-filters-link">
                  {t("common.clearFilters")}
                </button>
              )}
            </div>
          ) : (
            <div className="history-cards" aria-hidden={false}>
                {tabFilteredSessions.map((session) => {
                  const now = new Date();
                  const endDateRaw =
                    session.endDateTime ||
                    session.scheduledEnd ||
                    session.scheduledDateTime;
                  const endDate =
                    endDateRaw instanceof Date
                      ? endDateRaw
                      : endDateRaw
                      ? new Date(endDateRaw)
                      : null;
                  const isPast = endDate ? endDate.getTime() < now.getTime() : false;
                  // Same reading of the status as the home panel: an accepted
                  // session that is already over counts as finished.
                  const phase = sessionPhase(
                    { status: session.status, startTimestamp: session.scheduledDateTime, endTimestamp: endDateRaw },
                    now,
                  );

                  // Get payment amount from payments array
                  const payment = session.payments?.[0];
                  const amount = payment?.amount ? parseFloat(payment.amount) : null;

                  // Format time range
                  const startTimeStr = session.scheduledDateTime 
                    ? new Date(session.scheduledDateTime).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
                    : '';
                  const endTimeStr = session.endDateTime
                    ? new Date(session.endDateTime).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
                    : '';
                  const timeRange = startTimeStr && endTimeStr ? `${startTimeStr} - ${endTimeStr}` : '';

                  // The student's own submitted review for this session, if
                  // any (studentId is stored as the user id / `uid`).
                  const myId = user?.uid || user?.id;
                  const myReview = session.reviews?.find(
                    (r) =>
                      r.studentId === myId &&
                      r.tutorId === session.tutorId &&
                      r.rating !== null &&
                      r.status === 'done',
                  ) || null;

                  // Check if review is pending or already rated
                  const hasRating = !!myReview;
                  const canRate = !myReview &&
                    isPast &&
                    session.status !== 'Canceled' &&
                    session.status !== 'Rejected' &&
                    session.pendingReview &&
                    session.pendingReview.rating === null &&
                    (session.pendingReview.status === 'pending' || session.pendingReview.status === null);

                  const canShowAttachments =
                    session.status !== 'Canceled' && session.status !== 'Rejected';

                  return (
                    <div key={`card-${session.id}`} className={`history-card ${isPast ? "history-card--past" : "history-card--future"}`}>
                      <div className="history-card__content">
                        {/* 1. Materia y estado */}
                        <div className="history-card__head">
                          <div className="history-card__course">{getCourseName(session)}</div>
                          <span className={`history-card__status history-card__status--${phase}`}>
                            {t(`sessionsPanel.phase.${phase}`)}
                          </span>
                        </div>
                        
                        {/* 2. Fecha de la tutoría */}
                        <div className="history-card__date">{TutoringHistoryService.formatDate(session.scheduledDateTime)}</div>
                        
                        {/* 3. Costo de la tutoría */}
                        {amount && <div className="history-card__amount">${amount.toLocaleString('es-CO', { minimumFractionDigits: 2 })}</div>}
                        
                        {/* 4. Nombre del tutor */}
                        {session.tutorName && (
                          <div className="history-card__tutor">
                            {t("sessionsPanel.tutor")} {session.tutorName}
                          </div>
                        )}
                      </div>
                      
                      {session.endDateTime && isChatOpen({ status: session.status, endTimestamp: session.endDateTime }) && (
                        <div className="history-card__actions">
                          <Button asChild size="sm" variant="outline">
                            <Link href={routes.SESSION_CHAT(session.id)}>
                              <MessageSquare aria-hidden="true" />
                              {t("studentHistory.openChat")}
                            </Link>
                          </Button>
                        </div>
                      )}

                      {/* 5. Action buttons: refund for canceled, rate for completed */}
                      {needsRefundMethod(session) && session.isOrganizer !== false ? (
                        <div className="history-card__actions">
                          <button
                            type="button"
                            className="history-card__rate-btn"
                            onClick={() => {
                              setCancelSession(session);
                              setShowCancelModal(true);
                            }}
                            style={{ backgroundColor: "var(--calico-danger)", color: "#fff" }}
                          >
                            <AlertCircle className="w-4 h-4" style={{ marginRight: "6px" }} />
                            {t("studentHistory.selectRefundMethod") || "Select refund method"}
                          </button>
                        </div>
                      ) : isPast && (
                        <div className="history-card__actions">
                          {canRate ? (
                            <button
                              type="button"
                              className="history-card__rate-btn"
                              onClick={() => openModal(session)}
                              title={t("studentHistory.rateTeacher")}
                            >
                              {t("studentHistory.rateTeacher")}
                            </button>
                          ) : hasRating ? (
                            <button
                              type="button"
                              className="history-card__rate-btn"
                              onClick={() => openModal(session, { edit: true })}
                              title="Editar reseña"
                              style={{ backgroundColor: "#fff", color: "var(--calico-orange-text)", border: "1px solid var(--calico-orange)" }}
                            >
                              Editar reseña
                            </button>
                          ) : null}
                        </div>
                      )}

                      {hasRating && (
                        <div className="history-card__review">
                          <div className="history-card__review-stars" aria-label={`Calificación: ${myReview.rating} de 5`}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className="w-4 h-4"
                                fill={n <= myReview.rating ? "var(--calico-orange)" : "none"}
                                stroke={n <= myReview.rating ? "var(--calico-orange)" : "var(--calico-slate-300)"}
                              />
                            ))}
                          </div>
                          {myReview.comment && (
                            <p className="history-card__review-comment">"{myReview.comment}"</p>
                          )}
                        </div>
                      )}

                      {canShowAttachments && (
                        <SessionAttachments sessionId={session.id} canUpload />
                      )}

                      {canShowAttachments && session.materialsCount > 0 && (
                        // Remounts when the review changes: that is what unlocks the files.
                        <SessionMaterials
                          key={`${session.id}|${myReview?.comment ?? ""}`}
                          sessionId={session.id}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
          )}


        </div>
      </div>

      {}
      {showModal && selectedSession && (
        <ReviewModal
          session={selectedSession}
          onClose={closeModal}
          currentUser={user}
          allowEdit={editingReview}
        />
      )}

      {showCancelModal && cancelSession && (
        <CancellationModal
          isOpen={showCancelModal}
          onClose={() => {
            setShowCancelModal(false);
            setCancelSession(null);
          }}
          session={cancelSession}
          onCancellationSuccess={(updatedSession) => {
            setShowCancelModal(false);
            setCancelSession(null);
            loadTutoringHistory();
          }}
          currentUser={user}
        />
      )}
    </div>
  );
};

export default TutoringHistory;
