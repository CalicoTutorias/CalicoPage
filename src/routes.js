const routes = {
    LANDING:"/",
    HOME:"/home",
    EXPLORE:"/home/explore",
    SEARCH_TUTORS:"/home/buscar-tutores",
    FIND_TUTOR:"/home/find-tutor",

    // Tutor detail page (perfil completo + materias + reseñas + disponibilidad).
    // Optional `courseId` deep-links to a pre-selected subject.
    TUTOR_DETAIL: (tutorId, opts = {}) => {
        const base = `/home/buscar-tutores/tutor/${encodeURIComponent(tutorId)}`;
        if (opts.courseId) {
            const params = new URLSearchParams({ courseId: String(opts.courseId) });
            return `${base}?${params.toString()}`;
        }
        return base;
    },
    LOGIN:"/auth/login",
    REGISTER:"/auth/register",
    VERIFY_EMAIL: "/auth/verify-email",
    CONFIRM_EMAIL: "/auth/confirm-email",
    CONFIRM_UNIVERSITY_EMAIL: "/auth/confirmar-universidad",
    EMAIL_VERIFIED: "/auth/email-verified",
    FORGOT_PASSWORD: "/auth/forgot-password",
    RESET_PASSWORD: "/auth/reset-password",
    PROFILE: "/home/profile",
    // id of the university-email card on the profile (nudge and notification link here)
    UNIVERSITY_EMAIL_ANCHOR: "correo-universitario",
    // tutor's "About" card on the profile; arriving with it opens the edit form
    TUTOR_ABOUT_ANCHOR: "sobre-mi",
    // the photo uploader on the profile (first steps and the notice on the tutor home link here)
    PROFILE_PHOTO_ANCHOR: "profile-photo",
    // Lightweight one-screen flow to fill the fields Google sign-up skips
    // (phone + career). Reachable via the soft banner and the post-login
    // redirect for users whose profile is incomplete.
    COMPLETE_PROFILE: "/home/completar-perfil",

    HISTORY: "/home/history",
    // Buy an hours package with a tutor. Without the course, the page asks for it.
    // `start` and `end`: the first session, booked on those hours after paying.
    PACKAGE_BUY: ({ tutorId, courseId, hours, start, end } = {}) => {
        const params = new URLSearchParams();
        if (tutorId) params.set('tutorId', String(tutorId));
        if (courseId) params.set('courseId', String(courseId));
        if (hours) params.set('hours', String(hours));
        if (start) params.set('start', start instanceof Date ? start.toISOString() : start);
        if (end) params.set('end', end instanceof Date ? end.toISOString() : end);
        return `/home/paquetes/comprar?${params.toString()}`;
    },
    // Invitation to a group tutoring session. `key` is the token of the
    // invitation email or, for the invited account, the invitation id.
    INVITATION: (key) => `/invitacion/${encodeURIComponent(key)}`,
    // Session detail (tutor and students): where a change of time is proposed and answered.
    SESSION_DETAIL: (id) => `/sessions/${encodeURIComponent(id)}/detail`,
    // The same page, scrolled to the chat (SessionChatPanel).
    SESSION_CHAT: (id) => `/sessions/${encodeURIComponent(id)}/detail#chat`,
    PRIVACY_POLICY: "/privacy-policy",
    // Public news/announcements archive. Not linked from the landing body on
    // purpose (conversion surface) — only from the footer and the home widget.
    NEWS: "/noticias",
    TERMS_AND_CONDITIONS: "/terms-and-conditions",
    // Section 7 of the terms (hours packages).
    TERMS_PACKAGES_ANCHOR: "paquetes",

    // Booking page (replaces SessionConfirmationModal). Builder receives the
    // slot snapshot and serializes it to URL search params (refresh-safe).
    BOOK_SESSION: ({
        tutorId, courseId, start, end, slotId, parentAvailabilityId,
        slotIndex, price, tutorName, tutorEmail, course, location,
    } = {}) => {
        const params = new URLSearchParams();
        if (tutorId) params.set('tutorId', String(tutorId));
        if (courseId) params.set('courseId', String(courseId));
        if (start) params.set('start', start instanceof Date ? start.toISOString() : start);
        if (end) params.set('end', end instanceof Date ? end.toISOString() : end);
        if (slotId) params.set('slotId', String(slotId));
        if (parentAvailabilityId) params.set('parentAvailabilityId', String(parentAvailabilityId));
        if (slotIndex !== undefined && slotIndex !== null) params.set('slotIndex', String(slotIndex));
        if (price) params.set('price', String(price));
        if (tutorName) params.set('tutorName', tutorName);
        if (tutorEmail) params.set('tutorEmail', tutorEmail);
        if (course) params.set('course', course);
        if (location) params.set('location', location);
        return `/home/agendar?${params.toString()}`;
    },
    
    // Disponibilidad de un tutor (la de una materia vive en SEARCH_TUTORS, plan F8.6)
    INDIVIDUAL_AVAILABILITY: "/availability/individual",
    
    // Rutas específicas para tutores
    TUTOR_INICIO: '/tutor/inicio',
    // "Tus primeros pasos" (TutorOnboarding), en el inicio del tutor.
    TUTOR_FIRST_STEPS_ANCHOR: 'primeros-pasos',
    TUTOR_FIRST_STEPS: '/tutor/inicio#primeros-pasos',
    // The same card as a brand new tutor sees it. Admins only; saves nothing.
    TUTOR_FIRST_STEPS_PREVIEW: '/tutor/inicio?vista=primeros-pasos#primeros-pasos',
    // "Mis sesiones" of the tutor; the student's is HISTORY.
    TUTOR_MIS_TUTORIAS: '/tutor/mis-tutorias',
    TUTOR_SESSIONS_EVENTS: '/tutor/mis-tutorias?tipo=eventos',
    // Page lives at app/tutor/materias → URL /tutor/materias
    TUTOR_MATERIAS: '/tutor/materias',
    TUTOR_COURSES: '/tutor/materias',
    TUTOR_COURSE_DETAIL: (id) => `/tutor/materias/${id}`,
    // "Mis materias" con la ventana de pedir abierta en esa materia (enlace del
    // aviso "pide esta materia", plan F9.2). El correo arma la misma URL en
    // email.service.sendTutorCourseRecruit.
    TUTOR_COURSES_REQUEST_PARAM: 'pedir',
    TUTOR_COURSES_REQUEST: (courseId) => `/tutor/materias?pedir=${encodeURIComponent(courseId)}`,
    TUTOR_DISPONIBILIDAD: '/tutor/disponibilidad',
    // Publishes the hours on arrival: where Google's consent screen comes back to.
    TUTOR_DISPONIBILIDAD_SYNC: '/tutor/disponibilidad?calendar_connected=true',
    // Everything the tutor sets about how they are booked.
    TUTOR_AVAILABILITY_SETTINGS: '/tutor/disponibilidad/configuracion',
    TUTOR_AVAILABILITY_SETTINGS_PUBLISH: '/tutor/disponibilidad/configuracion?publicar=1',
    TUTOR_STATISTICS: '/tutor/statistics',
    // Section of the statistics page where tutors read the reviews they received.
    TUTOR_REVIEWS_ANCHOR: 'resenas',
    TUTOR_STATISTICS_REVIEWS: '/tutor/statistics#resenas',
    TUTOR_PAGOS: '/tutor/pagos',

    // Tutor onboarding
    APPLY_TUTOR: '/home/apply-tutor',

    // Admin dashboard
    ADMIN: '/home/admin',
    ADMIN_METRICS: '/home/admin/dashboard',
    // Métricas → Recompra y rentabilidad (antes la página Crecimiento).
    ADMIN_GROWTH: '/home/admin/dashboard?tab=growth',
    // Dinero: finanzas y pagos a tutores en una sola sección.
    ADMIN_FINANCE: '/home/admin/finanzas',
    ADMIN_PAYOUTS: '/home/admin/finanzas?tab=payouts',
    ADMIN_AUDIT: '/home/admin/audit',
    // Personas: usuarios y tutores en un directorio y una ficha por persona.
    ADMIN_USERS: '/home/admin/users',
    ADMIN_PEOPLE_TAB: (tab) => `/home/admin/users?tab=${tab}`,
    ADMIN_USER_DETAIL: (userId) => `/home/admin/users/${userId}`,
    // Events (public, admin, tutor)
    EVENTS: '/eventos',
    // The history tab of the same page (past events with their results).
    EVENTS_PAST: '/eventos?tab=pasados',
    // Same listing as EVENTS; the URL printed on posters (and their QR codes).
    REPASOS: '/repasos',
    EVENT_DETAIL: (slug, params = {}) => {
        const qs = new URLSearchParams();
        for (const key of ['inscribir', 'encuesta', 'ref', 'asistencia']) {
            if (params[key] !== undefined && params[key] !== null && params[key] !== false) {
                qs.set(key, String(params[key]));
            }
        }
        const query = qs.toString();
        return `/eventos/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`;
    },
    ADMIN_EVENTS: '/home/admin/eventos',
    ADMIN_EVENT_NEW: '/home/admin/eventos/nuevo',
    ADMIN_EVENT_DETAIL: (id) => `/home/admin/eventos/${id}`,
    ADMIN_EVENT_ANNOUNCEMENT: (id) => `/home/admin/eventos/${id}/anuncio`,
    // Leads to the tutor's sessions with only the events (TUTOR_SESSIONS_EVENTS).
    TUTOR_EVENTOS: '/tutor/eventos',

    // Tutores: pestaña de Personas; su gestión, pestaña «Tutor» de la ficha.
    ADMIN_TUTORS: '/home/admin/users?tab=tutors',
    ADMIN_TUTOR_DETAIL: (userId) => `/home/admin/users/${userId}?tab=tutor`,
    // Operations view of every session + payments that booked nothing.
    ADMIN_SESSIONS: '/home/admin/tutorias',
    // Sub-pestañas (?tab=) — ver docs/admin/ADMIN-REORG-FUNCTIONAL.md §3.
    ADMIN_SESSIONS_TAB: (tab) => `/home/admin/tutorias?tab=${tab}`,
    // Tutorías dadas entre dos días de Bogotá (YYYY-MM-DD, ambos inclusive).
    ADMIN_SESSIONS_RANGE: (from, to) => `/home/admin/tutorias?from=${from}&to=${to}`,
    // Tutorías con un reporte de «No llegó» sin decidir.
    ADMIN_SESSIONS_NO_SHOWS: '/home/admin/tutorias?noShow=true',
    // Tutorías con una alerta del chat sin revisar.
    ADMIN_SESSIONS_CHAT_ALERTS: '/home/admin/tutorias?chatAlert=true',
    ADMIN_COURSES_TAB: (tab) => `/home/admin/courses?tab=${tab}`,
    // Rutas viejas: redirigen (next.config.mjs) a su sub-pestaña.
    ADMIN_MANUAL_SESSIONS: '/home/admin/tutorias?tab=manual',
    ADMIN_COURSES: '/home/admin/courses',
    ADMIN_COURSE_NOTIFY: '/home/admin/users?tab=recruitment',
    // Marketing: redes sociales, cupones y noticias como sub-pestañas.
    ADMIN_MARKETING: '/home/admin/marketing',
    ADMIN_POSTS: '/home/admin/marketing',
    ADMIN_COUPONS: '/home/admin/marketing?tab=coupons',
    ADMIN_NEWS: '/home/admin/marketing?tab=news',
    ADMIN_POST_DETAIL: (slug) => `/home/admin/posts/${slug}`,
};

export default routes;
