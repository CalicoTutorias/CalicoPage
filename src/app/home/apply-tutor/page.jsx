"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle, FileText, GraduationCap, Clock, Users, BookOpen, ChevronRight, ArrowLeft, Video } from "lucide-react";
import { useAuth } from "../../context/SecureAuthContext";
import { TutorApplicationService } from "../../services/core/TutorApplicationService";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import {
  PHONE_COUNTRY_CODES,
  DEFAULT_PHONE_COUNTRY_CODE,
  splitPhone,
  joinPhone,
} from "@/shared/utils/phone";
import {
  sanitizePhoneDigits,
  isValidPhoneLocal,
  PHONE_MAX_DIGITS,
} from "@/shared/utils/validation";
import { courseDetail } from "@/shared/courses/course-detail";
import { GRADES_ACCEPT, coursesMissingVideo, gradesFileError, needsVideo } from "@/shared/tutors/interview";
import "./ApplyTutor.css";

const NS = "profile.applyTutor";

// ─── Custom hook: form logic + API call ──────────────────────────────────────

function useTutorApplicationForm({ initialPhone, availableCourses, onSuccess }) {
  const { t } = useI18n();
  const initialSplit = splitPhone(initialPhone);
  const [form, setForm] = useState({
    reasonsToTeach: "",
    monitoringExperience: "",
    grades: null, // File
    courses: {}, // { [courseId]: { experience: string, workSampleUrl: string } }
    phoneCountryCode: initialSplit.code,
    phoneLocal: initialSplit.local,
    llave: "",
  });
  const [errors, setErrors] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [serverError, setServerError] = useState(null);
  const uploaded = useRef(null); // { file, s3Key }: a retry does not upload the grades again

  // If the user object resolves after the form mounted, hydrate the phone
  // fields once with the saved value (don't override later edits).
  useEffect(() => {
    if (!initialPhone) return;
    setForm((prev) => {
      if (prev.phoneLocal) return prev;
      const { code, local } = splitPhone(initialPhone);
      return { ...prev, phoneCountryCode: code, phoneLocal: local };
    });
  }, [initialPhone]);

  const setField = useCallback((field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: null }));
  }, []);

  const toggleCourse = useCallback((courseId) => {
    setForm((prev) => {
      const newCourses = { ...prev.courses };
      if (courseId in newCourses) {
        delete newCourses[courseId];
      } else {
        newCourses[courseId] = { experience: "", workSampleUrl: "" };
      }
      return { ...prev, courses: newCourses };
    });
    setErrors((prev) => ({ ...prev, courses: null }));
  }, []);

  const setCourseField = useCallback((courseId, field, value) => {
    setForm((prev) => ({
      ...prev,
      courses: {
        ...prev.courses,
        [courseId]: { ...prev.courses[courseId], [field]: value },
      },
    }));
    if (field === "workSampleUrl") setErrors((prev) => ({ ...prev, videos: null }));
  }, []);

  const validate = () => {
    const next = {};
    if (form.reasonsToTeach.trim().length < 20) {
      next.reasonsToTeach = "Describe tu motivación con al menos 20 caracteres.";
    }
    if (Object.keys(form.courses).length === 0) {
      next.courses = "Selecciona al menos una materia.";
    }
    const missing = coursesMissingVideo(
      availableCourses.filter((c) => c.id in form.courses),
      (id) => form.courses[id].workSampleUrl,
    );
    if (missing.length > 0) next.videos = missing;
    const gradesError = form.grades
      ? gradesFileError({ mimeType: form.grades.type, fileSize: form.grades.size })
      : "GRADES_REQUIRED";
    if (gradesError) next.grades = t(`${NS}.errors.${gradesError}`);
    if (!isValidPhoneLocal(form.phoneLocal)) {
      next.phone = "Ingresa un número de WhatsApp válido (7 a 15 dígitos).";
    }
    if (form.llave.trim().length === 0) {
      next.llave = "Ingresa tu llave de pago (Nequi, Daviplata, etc.).";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setIsLoading(true);
    setServerError(null);
    try {
      const coursesArray = Object.entries(form.courses).map(([courseId, data]) => ({
        courseId,
        experience: data.experience.trim(),
        ...(data.workSampleUrl.trim() ? { workSampleUrl: data.workSampleUrl.trim() } : {}),
      }));

      if (uploaded.current?.file !== form.grades) {
        const upload = await TutorApplicationService.uploadGrades(form.grades);
        if (!upload.success) {
          setErrors({ grades: t(`${NS}.errors.${upload.code}`) });
          return;
        }
        uploaded.current = { file: form.grades, s3Key: upload.s3Key };
      }

      const result = await TutorApplicationService.submit({
        reasonsToTeach: form.reasonsToTeach.trim(),
        courses: coursesArray,
        gradesS3Key: uploaded.current.s3Key,
        monitoringExperience: form.monitoringExperience.trim(),
        contactInfo: {
          phone: joinPhone(form.phoneCountryCode, form.phoneLocal),
          preferredMethod: "WA",
          llave: form.llave.trim(),
        },
      });
      if (result.success) {
        onSuccess();
      } else if (result.ok === false && result.status === 0) {
        // authFetch couldn't reach the server (offline / CORS / timeout).
        setServerError("No pudimos conectarnos al servidor. Revisa tu conexión y vuelve a intentarlo.");
      } else if (result.code) {
        if (result.code.startsWith("GRADES_")) uploaded.current = null;
        setServerError(t(`${NS}.errors.${result.code}`));
      } else {
        setServerError(result.error || "Ocurrió un error. Intenta de nuevo.");
      }
    } catch (err) {
      console.error("[ApplyTutor] submit failed:", err);
      setServerError(err?.message || "Ocurrió un error inesperado. Intenta de nuevo.");
    } finally {
      setIsLoading(false);
    }
  };

  return { form, errors, isLoading, serverError, setField, toggleCourse, setCourseField, submit };
}

// ─── Intro screen ────────────────────────────────────────────────────────────

const RESPONSIBILITIES = [
  {
    icon: Clock,
    title: "Compromiso real de tiempo",
    description: "Debes responder solicitudes de tutoría en menos de 24 h y cumplir los horarios acordados.",
  },
  {
    icon: BookOpen,
    title: "Dominio del tema",
    description: "Solo podrás ofrecer materias en las que tengas un sólido conocimiento verificable.",
  },
  {
    icon: Users,
    title: "Trato respetuoso",
    description: "Toda interacción con estudiantes debe ser profesional y dentro de las políticas de Calico.",
  },
  {
    icon: GraduationCap,
    title: "Proceso de aprobación",
    description: "Tu solicitud será revisada por el equipo de Calico. Si es aprobada, recibirás un correo o mensaje de WhatsApp con los siguientes pasos.",
  },
];

function TutorIntroScreen({ onProceed }) {
  const { t } = useI18n();
  const router = useRouter();

  return (
    <div className="apply-tutor-page">
      <div className="apply-tutor-container">
        <div className="apply-tutor-header">
          <h1>¿Quieres ser tutor en Calico?</h1>
          <p>Antes de continuar, lee con atención lo que implica ser parte de nuestra red de tutores.</p>
        </div>

        <div className="apply-tutor-card">
          <div className="intro-responsibilities">
            {RESPONSIBILITIES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="intro-responsibility-item">
                <div className="intro-responsibility-icon">
                  <Icon size={20} />
                </div>
                <div>
                  <p className="intro-responsibility-title">{title}</p>
                  <p className="intro-responsibility-desc">{description}</p>
                </div>
              </div>
            ))}
            <div className="intro-responsibility-item">
              <div className="intro-responsibility-icon">
                <Video size={20} />
              </div>
              <div>
                <p className="intro-responsibility-title">{t('tutorHome.onboarding.camera.title')}</p>
                <p className="intro-responsibility-desc">{t('tutorHome.onboarding.camera.body')}</p>
              </div>
            </div>
            <div className="intro-responsibility-item">
              <div className="intro-responsibility-icon">
                <FileText size={20} />
              </div>
              <div>
                <p className="intro-responsibility-title">{t(`${NS}.need.title`)}</p>
                <p className="intro-responsibility-desc">{t(`${NS}.need.text`)}</p>
              </div>
            </div>
          </div>

          <div className="intro-note">
            <strong>Ten en cuenta:</strong> ser tutor no es para todos, y está bien. Es una decisión que requiere disposición, paciencia y amor por enseñar. Si no estás seguro, ¡puedes volver cuando te sientas listo!
          </div>

          <div className="intro-actions">
            <button className="apply-submit-btn" onClick={onProceed}>
              Sí, quiero aplicar <ChevronRight size={16} style={{ display: "inline", marginLeft: 4 }} />
            </button>
            <button
              className="intro-back-btn"
              onClick={() => router.push(routes.PROFILE)}
            >
              <ArrowLeft size={15} /> Volver a mi perfil
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function ApplyTutorPage() {
  const router = useRouter();
  const { user, refreshUserData } = useAuth();
  const { t } = useI18n();

  const [step, setStep] = useState("intro"); // 'intro' | 'form' | 'success'
  const [courses, setCourses] = useState([]);

  // Guard: redirect if already a tutor or already pending. Not right after
  // sending: the confirmation must stay on screen.
  useEffect(() => {
    if (!user.isLoggedIn || step === "success") return;
    if (user.isTutorApproved) {
      router.replace(routes.TUTOR_INICIO);
    }
    if (user.tutorApplicationStatus === "Pending") {
      router.replace(routes.HOME);
    }
  }, [user, router, step]);

  // Load courses for the subject selector
  useEffect(() => {
    fetch("/api/courses")
      .then((r) => r.json())
      .then((data) => {
        if (data.success) setCourses(data.courses);
      })
      .catch(() => {});
  }, []);

  const handleSuccess = useCallback(async () => {
    setStep("success");
    // Refresh auth context so Header updates immediately to "Solicitud en revisión"
    await refreshUserData();
  }, [refreshUserData]);

  const { form, errors, isLoading, serverError, setField, toggleCourse, setCourseField, submit } =
    useTutorApplicationForm({ initialPhone: user?.phone || "", availableCourses: courses, onSuccess: handleSuccess });

  if (step === "intro") {
    return <TutorIntroScreen onProceed={() => setStep("form")} />;
  }

  return (
    <div className="apply-tutor-page">
      <div className="apply-tutor-container">
        <div className="apply-tutor-header">
          <h1>Solicitud de tutor</h1>
          <p>Cuéntanos sobre ti. Revisaremos tu solicitud y te contactaremos pronto.</p>
        </div>

        <div className="apply-tutor-card">
          {step === "success" ? (
            <div className="apply-success">
              <div className="apply-success-icon">
                <CheckCircle size={36} />
              </div>
              <h2>¡Solicitud enviada!</h2>
              <p>
                Hemos recibido tu solicitud. Próximamente te contactaremos vía WA o email.
              </p>
            </div>
          ) : (
            <>
              {/* Reasons */}
              <div className="form-field">
                <label htmlFor="reasons">¿Por qué quieres ser tutor?</label>
                <textarea
                  id="reasons"
                  rows={4}
                  placeholder="Cuéntanos tu motivación, experiencia enseñando o qué te hace un buen candidato…"
                  value={form.reasonsToTeach}
                  onChange={(e) => setField("reasonsToTeach", e.target.value)}
                />
                {errors.reasonsToTeach && (
                  <span className="field-error">{errors.reasonsToTeach}</span>
                )}
              </div>

              {/* Subjects with Experience */}
              <div className="form-field">
                <label>{t("profile.applyTutor.selectCourses")}</label>
                {courses.length > 0 ? (
                  <>
                    <div className="subjects-grid">
                      {courses.map((course) => (
                        <button
                          key={course.id}
                          type="button"
                          className={`subject-chip ${course.id in form.courses ? "selected" : ""}`}
                          onClick={() => toggleCourse(course.id)}
                        >
                          <input
                            type="checkbox"
                            readOnly
                            checked={course.id in form.courses}
                            tabIndex={-1}
                          />
                          <span>
                            {course.name}
                            {courseDetail(course) && (
                              <span className="subject-chip-detail">{courseDetail(course)}</span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Dynamic experience fields for selected courses */}
                    {Object.keys(form.courses).length > 0 && (
                      <div className="experience-fields">
                        {courses
                          .filter((course) => course.id in form.courses)
                          .map((course) => (
                            <div key={course.id} className="experience-field">
                              <label htmlFor={`experience-${course.id}`}>
                                {course.name}{courseDetail(course) && ` (${courseDetail(course)})`}: {t("profile.applyTutor.experience")}
                              </label>
                              <textarea
                                id={`experience-${course.id}`}
                                rows={3}
                                placeholder={t("profile.applyTutor.experiencePlaceholder")}
                                value={form.courses[course.id]?.experience || ""}
                                onChange={(e) => setCourseField(course.id, "experience", e.target.value)}
                              />
                              {needsVideo(course) && (
                                <>
                                  <label htmlFor={`video-${course.id}`}>
                                    {t(`${NS}.video.label`, { course: course.label || course.name })}
                                  </label>
                                  <input
                                    id={`video-${course.id}`}
                                    type="url"
                                    placeholder="https://"
                                    maxLength={500}
                                    value={form.courses[course.id]?.workSampleUrl || ""}
                                    onChange={(e) => setCourseField(course.id, "workSampleUrl", e.target.value)}
                                    aria-describedby={`video-hint-${course.id}`}
                                    aria-invalid={Boolean(errors.videos?.includes(course.id))}
                                  />
                                  <span id={`video-hint-${course.id}`} className="field-hint">{t(`${NS}.video.hint`)}</span>
                                  {errors.videos?.includes(course.id) && (
                                    <span className="field-error">{t(`${NS}.errors.VIDEO_REQUIRED`)}</span>
                                  )}
                                </>
                              )}
                            </div>
                          ))}
                      </div>
                    )}
                  </>
                ) : (
                  <span className="field-hint">Cargando materias…</span>
                )}
                {errors.courses && (
                  <span className="field-error">{errors.courses}</span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="grades">{t(`${NS}.grades.label`)}</label>
                <input
                  id="grades"
                  type="file"
                  accept={GRADES_ACCEPT}
                  onChange={(e) => setField("grades", e.target.files?.[0] ?? null)}
                  aria-describedby="grades-hint"
                  aria-invalid={Boolean(errors.grades)}
                />
                <span id="grades-hint" className="field-hint">{t(`${NS}.grades.hint`)}</span>
                {errors.grades && <span className="field-error">{errors.grades}</span>}
              </div>

              <div className="form-field">
                <label htmlFor="monitoring">{t(`${NS}.monitoring.label`)}</label>
                <textarea
                  id="monitoring"
                  rows={3}
                  maxLength={2000}
                  placeholder={t(`${NS}.monitoring.placeholder`)}
                  value={form.monitoringExperience}
                  onChange={(e) => setField("monitoringExperience", e.target.value)}
                />
              </div>

              {/* WhatsApp — prellena con el teléfono ya registrado del usuario.
                  Si lo cambia aquí, sobrescribe users.phone_number en el backend
                  (no guardamos un número de WhatsApp aparte). */}
              <div className="form-field">
                <label htmlFor="phone">Número de WhatsApp</label>
                <div className="contact-row">
                  <select
                    value={form.phoneCountryCode}
                    onChange={(e) => setField("phoneCountryCode", e.target.value)}
                    aria-label="Código de país"
                  >
                    {PHONE_COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code} title={c.label}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="phone"
                    type="tel"
                    inputMode="numeric"
                    placeholder="300 123 4567"
                    value={form.phoneLocal}
                    maxLength={PHONE_MAX_DIGITS}
                    onChange={(e) => setField("phoneLocal", sanitizePhoneDigits(e.target.value).slice(0, PHONE_MAX_DIGITS))}
                  />
                </div>
                {errors.phone && <span className="field-error">{errors.phone}</span>}
                <span className="field-hint">
                  {user?.phone
                    ? "Este es el número que registraste. Puedes actualizarlo aquí si quieres y se guardará en tu perfil."
                    : "Te contactaremos por WhatsApp a este número si tu solicitud avanza."}
                </span>
              </div>

              {/* Llave de pago */}
              <div className="form-field">
                <label htmlFor="llave">Llave de pago</label>
                <input
                  id="llave"
                  type="text"
                  placeholder="ej. @felipe-rueda · 3001234567 · cc 1023456789"
                  value={form.llave}
                  onChange={(e) => setField("llave", e.target.value)}
                />
                {errors.llave && <span className="field-error">{errors.llave}</span>}
                <span className="field-hint">
                  Ingresa tu llave (Nequi, Daviplata u otra) para recibir el pago de tus
                  tutorías. Escríbela exactamente como aparece en tu app, incluyendo el
                  &quot;@&quot; si aplica, para evitar confusiones en las transferencias.
                </span>
              </div>

              {serverError && (
                <span className="field-error" style={{ textAlign: "center" }}>
                  {serverError}
                </span>
              )}

              {/* If validation fails after a click, surface a single line
                  pointing the user to the inline errors above — easy to miss
                  on a long form. */}
              {!serverError && Object.values(errors).some(Boolean) && (
                <span className="field-error" style={{ textAlign: "center" }}>
                  Revisa los campos marcados arriba antes de enviar.
                </span>
              )}

              <button
                type="button"
                className="apply-submit-btn"
                onClick={submit}
                disabled={isLoading}
              >
                {isLoading && <span className="apply-submit-spinner" aria-hidden="true" />}
                {isLoading ? "Enviando…" : "Enviar solicitud"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
