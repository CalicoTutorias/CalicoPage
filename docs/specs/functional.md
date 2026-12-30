# Calico — Functional Specification

Describes what the system does from a user perspective: flows, rules, and edge cases. For how it is built see [technical.md](technical.md).

---

## 1. Authentication & Registration

### 1.1 Registration

1. User fills: full name, email, password (min 6 chars, 1 uppercase, 1 special char), confirm password, phone (with country code), career (from dropdown)
2. User accepts Terms & Conditions and Privacy Policy
3. System creates account, sends verification email via Brevo
4. **No JWT is issued at registration** — email must be verified before login is possible

The terms and the privacy policy open in a window on top of the form (`TermsModal`; Escape closes it), so nothing typed is lost. It shows the published documents, the same texts as their pages, in the person's language.

### 1.2 Email Verification

- User opens verification email and clicks the link
- System marks `isEmailVerified = true`
- If email does not arrive: user can request a resend from the verification page
- Until verified, login is blocked with `EMAIL_NOT_VERIFIED` (403)

### 1.3 Login

- Email + password, or "Continue with Google" (OAuth)
- On success: JWT issued, stored in `localStorage` as `calico_auth_token`
- On failure: wrong credentials → 401; unverified email → 403

### 1.4 Password Recovery

1. "Forgot password?" → enter email
2. System sends reset link via Brevo
3. User follows link → sets new password

**Look of the access pages:** login and registration share the orange patch (`AuthBrandPanel`: logo, tagline and three short benefits; the lighter patch behind it sways slowly, and stays still for people who ask for less motion). The one-step pages (verify email, recover password, confirm university) share one card (`components/Auth/AuthCard`), with the cat in all of them except the form of "¿Olvidaste tu contraseña?". The way back to login is a text link at the end of the card. Every form uses the fields of `components/Auth/AuthFields`, and every error comes from the ES/EN texts, never from the code the API answers.

### 1.5 Role Toggle (Student ↔ Tutor)

Approved tutors can switch between student view and tutor view from the header (a label with the current role, between the bell and the photo; pressing it changes role, and screen readers hear which one it changes to) or their profile page. The role toggle does not affect auth — it's a UI navigation state. Both roles share one account.

### 1.5.1 My Profile ("Mi perfil", `/home/profile`)

The same page for students and tutors. On a computer the header goes across the top, then the activity on the left and the person's data on the right; on a phone, one column in that order.

- **Header:** photo, name, career, the verified university badge, "Editar perfil" and, for a tutor, the availability label. Under them, the figures: sessions, hours and courses, plus the public rating for a tutor. A session counts when it ended, even if nobody marked it as completed; canceled ones and no-shows (confirmed or under review) do not. Hours add the real length of those sessions. They come from the latest 100 sessions; with that many they end in "+". Before the first session there are no figures.
- **Next sessions:** the three that come first, with the same card and action as on the home, and a link to all of them. With none, where to get one.
- **About me and tutoring settings (tutors):** the description, and longest session, hours a day, group size, packages and whether Google Calendar is connected (read only; the link opens `/tutor/disponibilidad/configuracion`, where they are changed). Who is not a tutor has the application instead.
- **Personal information:** email, university email, phone and Bre-B key (tutors).
- **Account:** password, change of view (tutors) and log out.

**The student never sees the rating tutors give them**, not even the average: no page shows it and no route returns it to them. Tutors see the average of the students who book them, and admins see it all.

**University email:** one line that asks to confirm it. It is not shown to who signed up with a university email or already confirmed one.

**Links to one part:** `#correo-universitario`, `#sobre-mi` (also opens the form, in the tutor view) and `#profile-photo`.

### 1.6 Terms and Privacy

`/terms-and-conditions` and `/privacy-policy` share one template (`components/LegalPage`): site header, index, text and footer. The index is made from the titles of the texts and marks the section being read; on phones it is a drop-down that stays at the top. Links to a section work (`/terms-and-conditions#paquetes`, used by the package purchase). They open in the same tab, and "Volver" returns to the previous page of the site, or to the landing when there is none. The purchase, being a form, opens them in a new tab: there "Volver" closes it.

---

### 1.7 Homes and pending notices

Both homes open with the same low strip: "Hola, …", one useful line (the session in progress, the next one, the requests a tutor has not answered or, with nothing booked, what to do) and a ball of yarn. It has no buttons.

- **Student:** greeting, what waits for an answer, figures, sessions and the rest. "Completa tu perfil" is one line here, not on every page.
- **Tutor:** the first steps while a required one is missing (§3.2.1); after that, figures, sessions, courses and performance.
- **Something pending** is a dot on "Inicio" in the menu, with the reason in one line on that page. For a tutor: students cannot find them or a required step is missing (on the student side the dot is on the role label). For a student: the profile is incomplete. It goes away without reloading when the cause is solved. The university email never lights it: that is only in the profile.
- **Menu:** Inicio, Disponibilidad, Mis sesiones, Materias and Ingresos for tutors; Inicio, Agendar and Mis sesiones for students.

---

## 2. Student Flows

### 2.0 Landing (`/`)

What Calico offers has to be clear on the first screen: tutors who specialize in the student's courses. Nothing on it is typed by hand as if it were real.

- **Figures:** specialized tutors, average rating and sessions held. `src/shared/marketing/landing-figures.js` decides: tutors and rating show only from 10 tutors and 10 reviews; tutors and sessions are rounded down to the ten ("40+") and the average is never rounded up. Sessions start at 150, the team's count with the ones arranged outside the site, until the database has more. If they do not load, the strip is not there.
- **Example:** a real free hour with its course, the tutor's first name and its price. The button opens that course's times, where the hour is checked again. With no free hour, or if it does not load, a course of the catalogue is shown labelled "Ejemplo", without a tutor.
- **Benefits:** four cards that light up every 5 s, for students and for tutors. Each shows its title, and its description under the pointer, with the keyboard or, on a touch screen, with a tap. They stop under the pointer or the focus, or when one is picked, and stay still with reduced motion.
- **Subjects:** one strip per career with its number of courses. Choosing one shows up to eight of them in the same place and a link to all (`/home/buscar-tutores?career=<code>`).
- **Closing search:** goes to the course search with what was written.

### 2.1 Finding a time (by subject)

Since 2026-12 (team decisions F8.5–F8.6) the student starts from the subject, not the tutor: most want a session as soon as possible and care less about who gives it.

- The "Agendar" menu entry opens the course search (`/home/buscar-tutores`): search by name, code or acronym; "Filtrar" opens career, difficulty and order, and says how many are on. All of it lives in the URL (`?search=`, `?career=ISIS`, `?complexity=`, `?sort=`), so a list can be shared, and opening a course and going back (with "Volver" or the browser) keeps the filters and the place. The first order ("Para ti") puts the courses with tutors before the ones without, and inside each group the student's own career first; with no session, by number of tutors. There is no tutor tab and no search by tutor name.
- Course cards show a drawing of the subject (`CourseArt`, chosen from the course's name and career), the name, the difficulty (`courses.complexity`: one, two or three bars, green, orange or red, whose tooltip says **Fácil / Intermedio / Difícil** and what it means, `DifficultyIcon`) the career and code, how many tutors are listed and the price **from** (the lowest price per hour among those tutors; nothing without them, where "Avísame" is offered); the difficulty also shows in the open course and in each course of a tutor's profile. It does not change the price of a session; the whole card opens **the course's calendar**.
- **Course calendar:** the open course is named once, at the top (back, name, career and code, difficulty). Below, the student answers *when, how much and with whom* in that order: the length (1 h / 1 h 30 / 2 h, only the ones someone offers), a day of the **month calendar** (days without an hour of that length are dimmed and cannot be picked; the first one with hours is already open; no month outside the ones with hours) and the **hours of that day**. Each hour lists its tutors with photo, name, ★ rating in that subject (without reviews there, their overall rating marked "en otras materias"; "Nuevo en Calico" only with no review at all), the **total price for the chosen length** and "Agendar", which opens the booking page. More than three tutors in an hour stay behind "Ver más". The hours can be ordered by time, price or rating; by price or rating each hour goes by its best tutor and a tie goes to the nearest hour. If a new length leaves the chosen day without hours, it says so and offers the next day that has them. Under the calendar, "¿Prefieres elegir por tutor?" lists every tutor of the course. Any photo or name opens that tutor's profile with the course chosen. The day, length and order are kept in the tab, so coming back from a profile does not start over. With no time at all, the "Avísame" button. (By hour again since the redesign of 2026-12; it replaces the card per tutor of 2026-12-25 and its Mañana / Tarde / Noche.) Hour packages are not announced here: they show once the tutor is known, in the booking summary and in the tutor's profile.
- It is computed on the server with the rules of the charge: published blocks, the buffer around other bookings, the tutor's max hours per day and longest session, and **6 h notice**. A tutor browsing is never offered to themself.
- `?courseId=` opens that course directly (the "Avísame" email links there).
- Anonymous visitors can browse; picking a time opens the login modal and keeps the choice.
- **Tutor profile:** photo, name, rating, sessions given and their description; then the courses they teach with what they charge per hour in each, their own calendar (the same one, with the price of each hour) and their reviews. The course of the link is already chosen, or the only one they teach; coming from a course's calendar keeps its day and length.

**Who is listed (visibility rule):** every student-facing tutor list (the course calendar and its tutor list, `GET /api/users/tutors`) and the "N tutores disponibles" counter on course cards only include tutors that are approved, active, **have a profile photo, offer at least one subject (`Approved`: not under review, rejected or paused; by subject, that very one) and have at least 3 free hours in the next 7 days** (`MIN_LISTING_HOURS`; "free" = published blocks minus already-booked sessions). A tutor with no schedule, or with under the minimum, is hidden — there would be nothing to book. Since 2026-12-22 (plan F9.3) a tutor without a photo is hidden too, whatever their schedule; uploading the first photo makes them visible again at once and notifies the students waiting on their subjects ("Avísame"). The same rule drives the "Avísame" flow (§2.1 course cards without visible tutors). Direct links to a tutor profile keep working.

### 2.2 Booking a Session

- **Length: 1 h, 1 h 30 or 2 h** (since 2026-11-21; before, always 1 h). The student picks it above the slots; only starts where the whole session fits in the tutor's block (buffer included) are shown, every hour from the block start. **Price = the tutor's price per hour for that course × hours** (1 h 30 = ×1.5, 2 h = ×2), computed on the server for the Wompi charge and the coupon preview; any client amount is ignored.
- **Each tutor sets their price per hour** for every approved or paused course on `/tutor/materias` (since 2027-1). By default it is the course's recommended price, set by Calico; they can go from 10 % below to 25 % above it, in whole pesos (45 000 → 40 500 to 56 250), whatever the course level. Setting the recommended price, or "Usar el recomendado", means following Calico: if it changes, theirs changes too. If Calico moves the range and a tutor's own price falls outside, the nearest limit is charged. Students see each tutor's price in search, on the profile, in the course calendar and when booking; coupons, group surcharges, hours packages and manual sessions all start from it. If the tutor changes it while a student is on the payment page, Wompi does not open and the page shows the new total. Payments and packages already bought keep their price.
- **Each tutor sets on `/tutor/disponibilidad/configuracion`** ("Configuración" → "Duración de tus tutorías") the longest session they accept (default 2 h: everyone accepts all three) and their **max hours of tutoring per day** (counts hours, not sessions: two 2 h sessions = 4 h; default 5). Rules in `src/shared/sessions/session-duration.js`; the server re-checks both before charging (`INVALID_DURATION`, `MAX_SESSIONS_REACHED`). The day is the tutor's local day.

1. Select a length and a time slot from a tutor's available blocks
2. Review summary: subject, tutor, date, time, base price, platform commission
3. Enter Google Meet email (the session link will be sent here)
4. Upload payment proof (JPG/PNG/PDF, max 5 MB) — applies to manual transfer flows
5. Click "Confirmar Reserva" → session created in `Pending` state
6. Success modal shows Google Meet link, session details

Payment flow (Wompi):
- Frontend shows the server-computed price (fetched from `/api/courses/[id]`, computed with `computeSessionAmount`)
- Wompi widget initializes with server-signed `amountInCents`
- On Wompi completion, webhook fires → session moves to `Pending` (awaiting tutor acceptance)
- The browser also confirms the approved transaction (`confirm-payment`); either path books the session once (idempotent on the Wompi transaction id)
- If the approved charge cannot be registered (Wompi API unreachable, slot refused, server error), the student never sees the technical error: the form shows "Recibimos tu pago, pero la sesión no quedó registrada", the reference and a WhatsApp button to support, and stays locked (never "pay again"). Wompi re-sends the webhook and support can replay the transaction from the admin reconcile endpoint or ask the student to book again after refunding (`docs/ops/payments-recovery.md`)

### 2.2.1 Group Sessions

A student can take a session with friends (since 2026-11-26). Rules in `src/shared/sessions/group-session.js`; invitations in `src/lib/services/session-invitation.service.js`.

- **Size:** up to **6 people, counting the student who books**. Each tutor can lower it on `/tutor/disponibilidad/configuracion` ("Configuración" → "Tutorías grupales": 1 = individual only, default 6, so every tutor accepts groups unless they turn it down). The server refuses a bigger group before charging (`GROUP_SIZE_NOT_ALLOWED`).
- **Price:** the tutor's price per hour × hours **+ 10 % of the price per hour per extra person per hour** (45 000/h, 3 people for 1 h 30 = 2 × 4 500 × 1.5 = 13 500 on top; the per-hour figure is rounded to the peso and shown in the booking form). The surcharge is part of the list price; the tutor gets half of it and Calico the other half (`fees.js` `GROUP_SURCHARGE_TUTOR_SHARE`), while the rest of the price keeps the 80/20 split. Group payments from before 2027-1 keep what they stored: 10 000 COP per person per hour, split 85/15.
- **Who pays:** the student who books pays for every seat in one Wompi charge. Guests pay nothing and never see what was paid.
- **Coupons** discount the base price only, never the surcharge. A 100 % courtesy coupon on a group still charges the surcharge through Wompi (a group booking is never free).
- **Invitations:** the booking form asks how many people and, optionally, the guests' emails. Once the payment is confirmed each guest gets an email with a link (and an in-app notification if that address already has an account). Emails left empty can be added later from the session detail.
- **Accepting:** the link opens `/invitacion/…` without logging in (who invites, course, tutor, time, seats). Accepting needs an account: the guest logs in or registers and comes back to the invitation. The link is single-use and works for whoever holds it, even with an account under another address. On accept the guest joins the session, is added to its Google Calendar event (so they get the Meet), receives the "tutoría confirmada" email and sees the session in their home and history; the organiser and the tutor are notified. A guest can also decline, with or without an account.
- **Managing the group** (session detail, only the student who booked, until the session starts): see who accepted, invite into a free seat, re-send a pending invitation (new link, the old one stops working; at most 3 sends, 5 minutes apart) or withdraw it. Never more invitations than paid seats. Adding seats after paying is not possible.
- **Leaving / canceling:** a guest can only **leave** (before the session starts): their seat is free again and the organiser can invite someone else; nothing is refunded. Only the student who booked can **cancel** the session (same rules and refund flow as an individual one, §3.6); it is canceled for everyone and the guests are told by email and in the app. A tutor or admin cancellation also reaches every student; the refund goes to whoever paid.
- **Privacy:** students of a group see each other's name, never the email. The tutor sees every student (name and private rating, no email). Only the organiser sees the invited addresses.
- **Reviews and material:** every student of the group can rate the tutor and unlocks the material with their own review; the tutor rates each student.

### 2.2.2 Changing the Time by Agreement

When tutor and student agree (usually over WhatsApp) to move a session, either of them proposes the new time in Calico and the other one confirms it (since 2026-11-27). Rules in `src/shared/sessions/reschedule.js`; flow in `src/lib/services/session-reschedule.service.js`.

- **Who:** the tutor, or the student who booked. The other one answers: the tutor answers a student's proposal, the student who booked answers the tutor's. In a group session the guests do not vote — whoever booked speaks for the group — but they see that a change is proposed, are notified when the session moves and can leave it.
- **When:** only `Pending` / `Accepted` sessions that have not started, and only while the tutor has not been paid for them. There is no notice limit (unlike cancelling): the change needs the other side's yes.
- **What moves:** only the start; the session keeps its duration, payment, Meet link and Calendar event. The new start must be in the future, different from the current one and at most 90 days ahead. It does **not** have to be inside the tutor's published availability (the tutor agrees to it by proposing or accepting); it only cannot overlap another session of that tutor.
- **Proposing** (session detail → "Cambio de horario"): new date and time (Colombia time) plus an optional note (300 characters). The other side gets an email, an in-app notification and a card on their home ("Cambios de horario por responder"). Nothing moves yet. One open proposal per session; at most 5 proposals per person per session.
- **Answering** (same card): *Aceptar nuevo horario* moves the session and its Calendar event (Google emails every attendee the update); *Rechazar* leaves it where it was. Either way whoever proposed gets an email and a notification. Whoever proposed can withdraw the proposal while it is unanswered.
- **A proposal stops counting** when the session starts, when the proposed time passes, or when the session is no longer where it was when proposed (cancelled, moved by Calico, given to another tutor). It then disappears from the card and cannot be accepted.
- If the Calendar event cannot be moved the session still moves; the person accepting is told to go by the time shown in Calico, and the failure is reported to Sentry.
- Calico (admin) can still move any session without asking anyone (§4, `/home/admin/tutorias`).

### 2.2.3 No-shows ("No llegó")

Since plan F7-A. Whoever came waits 15 minutes and then reports, from the session detail, that the other side did not:

- **Who reports:** the tutor ("No llegó el estudiante"; in a group only when nobody came) or the student who booked ("No llegó mi tutor"). A guest of a group cannot. Optional note, only admins read it.
- **When:** from 15 minutes after the start until 48 hours after the end. One report per session and time. Not once the tutor was paid for the session or a student already rated it.
- **Meanwhile:** the tutor's payout, the automatic completion, the reviews and canceling or moving the session are on hold. Whoever was reported gets a notification and a link to write to Calico ("Si quieres que analicemos tu caso, escríbenos").
- **An admin decides** (Inicio → "Reportes de «No llegó» por decidir", or Tutorías → the session), and may contradict the report:

| Decision | Session | Money |
|---|---|---|
| The student did not come | Completed, nobody rates anybody | No refund. The tutor gets (payout base − Wompi fee) / 2, Calico the other half. 45 000 COP → 21 374 |
| The tutor did not come: refund | Canceled, charged to the tutor | Dinero → Devoluciones when it was paid. Penalty |
| The tutor did not come: reschedule | Same session and payment at a new time | No extra cost, no penalty |
| The session did take place | As it was | As always |

- **Afterwards** both sides read the decision in the session detail, with the link to write to Calico: on the canceled session if it was refunded, or until the new time starts if it was moved.
- **Penalty:** only when the tutor did not come and the money was refunded (moving the session has none, Felipe 2026-12-22). On the tutor's next session, and only that one, Calico keeps 30 % instead of 20 % (half of a group surcharge, as always). It is charged on its own to the first paid session that starts after the decision, once it ends. Two no-shows go to two different sessions. If the session that carried it is later canceled, moved or ends in a student no-show, the penalty waits for the next one. Dinero → Pagar a tutores lists the tutors who still have one pending.

### 2.2.4 Session chat

Tutor and students write to each other from the session detail ("Espérame 5 minutos"), without sharing a phone number or an email: neither side sees the other's address, only admins do.

- **When:** from the confirmation until 48 hours after the session ends; a canceled session has no chat. In a group everyone shares one conversation. Anonymous students (manual sessions) cannot log in, so there is no chat with them.
- **Quick messages:** "Espérame 5 minutos", "Ya estoy en la llamada", "No me abre el link".
- **Whoever is not in the chat** gets an email with the message and a notification, at most once every 10 minutes per session.
- **Admins read every chat** (Tutorías → the session), and the chat says so. A message with a phone number (in digits, spelled out or split over several messages), WhatsApp or its nicknames (WA, wpp, wsp, wasap…), "número"/"celular", an email, a social network, an outside link or a payment on the side shows the sender a warning first. They can still send it: the admins get a notification and it waits in Inicio → "Alertas en los chats por revisar" until one of them marks it as reviewed.
- **Deleted** 30 days after the session, unless it has an alert to review or an undecided "No llegó" report.

### 2.2.5 The tutor confirms every paid session

No paid session counts as confirmed until its tutor says so: individual, group, booked with a 100 % coupon or on a prepaid package. Sessions Calico registers by hand (§4) stay out: they are agreed with the tutor before. Rules in `src/shared/sessions/tutor-confirmation.js`; flow in `src/lib/services/tutor-confirmation*.service.js` and `session-rebook.service.js`.

- **After paying** the session is `Pending`: it holds the tutor's time and the student reads "Falta que el tutor confirme". There is no calendar event nor Meet link yet. The tutor gets an email (type, course, student, date, time, modality, topics) with **Confirmar** and **Denegar**, and an in-app notification. `Schedule.autoAcceptSession` no longer has any effect.
- **Answering:** from the email (`/responder-tutoria/…`, no login: the signed link is only for that tutor and that session, and dies with the time to answer) or from the session's detail. Opening the link changes nothing; a second press answers. Declining takes an optional reason (300 characters) that the student reads.
- **Time to answer:** 2 hours from the request (`TUTOR_RESPONSE_WINDOW_MINUTES`), never past the start of the session. The email, its page and the session's detail say until when, and why: "Esto se hace para que el estudiante pueda reagendar la tutoría". A late answer is refused. Changing the tutor from the admin starts the time again.
- **Confirm:** calendar event with Meet, email and notification to every student, and a receipt with the Meet link to the tutor. Not possible once the session has started.
- **Decline:** the session stays as `Rejected`, with who, when, how and why. The time is free again. Every student gets an email and a notification; the one who booked reads who else can teach that course at the same time (up to 5 tutors) or, with nobody, that they have to choose another time. Hours of a package go back to it.
- **Booking it again** (`/sessions/[id]/reagendar`, only who booked). The student first chooses what to keep: another tutor at that same time, the same tutor at another time, or another tutor at another time. Whoever declined or did not answer for that time is not offered for it again. The payment moves to the new session, so nothing is charged again; that is possible with the same tutor or with one of the same price. A tutor with another price is a new booking, paid apart. The new session waits for its tutor too, and guests and files move with it. On a package, the hours are used from the tutor's calendar.
- **Or the money back:** 100 %, choosing how, as when a tutor cancels. Once asked, that payment can no longer be used to book again.
- **In "Mis sesiones"**, on the home and on the profile, a declined session stays among the coming ones, highlighted and with **Reagendar tutoría**, until it is booked again or the refund is asked.
- **Twice or at the same time:** the first answer wins. The same answer again says how it is; the opposite one is refused and shows the state.
- **A tutor who does not answer in time** (`tutor-timeout.service.js`, a job every 5 minutes: [docs/ops/tutor-timeouts.md](../ops/tutor-timeouts.md)). The session closes as `Rejected` with `tutor_response = NoResponse` and stays as history. Nobody is assigned: the student chooses, or asks for the 100 % refund.
  - **Somebody can at the same time:** email and notification with up to 3 tutors (same price first, then by rating) who are free and can still be booked with their minimum notice (6 h, `bookingNoticeMinutesOf`), and until when: the limit of the first of them to close, never the last.
  - **Nobody can:** email and notification to choose another time or write to Calico on WhatsApp (`timeout_outcome = NoAlternatives`).
  - **Reminder:** one email 20 minutes before the limit, only if exactly one tutor is left and the student has neither booked again nor asked for the refund. More than 10 minutes late, it is not sent.
  - **Only from 10 a. m. to 10 p. m.** (Bogotá). What expires at night is told at 10 a. m., after looking everything up again: a tutor with less than 20 minutes left is not offered. A limit that falls at night is told as 10 p. m. of the evening before. Declining is still told at once, at any hour.
  - In a group, the guests hear it and only who booked can choose.

### 2.3 Session Attachments

Students can attach study materials to a session in two moments:
- **At booking time**: upload during the booking flow (PDF/PNG/JPG/DOC/DOCX, max 10 MB per file, max 5 per session)
- **After booking, from the session's detail**: add more files to any session that was not canceled or rejected

Downloads are secured: only the session's student and the assigned tutor can access download links.

### 2.3.1 Session Material

The opposite direction of attachments: the tutor or an admin leave files for the student to study after the session, on any session that was not canceled or rejected. Tutors do it from the session's details, admins from the list in Manual Sessions or from the session history in the Dashboard. A tutor only removes their own files; an admin, any. Up to 20 files of up to 100 MB each, with the same types as the material of a repaso.

**No review, no material.** Like in a repaso, the student sees how many files there are and what unlocks them, but neither their names nor a download, until they leave a review **with a comment** for that session.

**Rating the material.** Under the unlocked list the student is asked "¿Te sirvió este material?" and can give 1 to 5 stars to **all** the material of the session (not to each file). It is optional and can be changed at any time. The tutor and admins see the average and how many students rated it next to the material; students never see it. Reviews are public on the tutor's profile as soon as they are submitted, so the comment is public by then. Stars alone do not unlock it: the student can edit the review and add the comment. Since a session can only be reviewed once it has ended, the material is never available before that. An anonymous student cannot log in, so they cannot get it.

### 2.4 My Sessions ("Mis sesiones")

One list with the tutoring sessions **and** the events of the user, the same screen for both roles: `/home/history` for the student, `/tutor/mis-tutorias` for the tutor. `/tutor/eventos` leads to the second one with only the events. The homes show the same cards.

- **Tabs**: **Próximas**, **Pasadas**, **Canceladas**, each with its count. An accepted session that is already over counts as finished.
- **Filters**: tutoring or events, subject, and dates (Bogotá days). Tab and filters live in the address (`?estado=pasadas&tipo=eventos&materia=…&desde=…&hasta=…`).
- If the sessions or the events cannot be loaded, the other ones still show, with a notice to retry.
- It lists the latest 100 tutoring sessions.

Each card shows subject, date, person, state and **one** action, the first that applies:

| | Order |
|---|---|
| Student | Elegir devolución → Entrar (from 15 min before) → Responder cambio de hora → Calificar |
| Tutor | Aceptar → Entrar → Responder cambio de hora → Ver detalle |

A student with a refund method still to choose sees a notice above the list, whatever the tab.

The card opens the detail, where everything else is: chat, files (the student can add more), material, guests, proposing another time (§2.2.2), canceling, "No llegó", the student's own review and what was paid. A canceled session shows what it was and what it cost.

An event opens its page. The student joins from 15 minutes before and is offered the survey when it can be answered; the tutor has the meeting link at any time, the confirmed sign-ups and the rating of the material.

### 2.5 Rating a Tutor

- Available once session status is `Completed`
- 1–5 stars + optional text comment
- Bidirectional: tutor also rates the student

### 2.6 Favourites

Students can save tutors to a favourites list for quick access.

---

### 2.7 Discount Coupons

On the booking page the student can enter a coupon code before paying (card "Pago Seguro con Wompi").

1. "Aplicar" calls `POST /api/payments/validate-coupon` → the server recomputes the list price (course price × hours) and returns the preview: **Antes / Ahora / Ahorras**. Nothing is reserved yet.
2. "Pagar" sends only the `couponCode` to `create-intent`. The server validates again, **reserves one use** (a `RESERVED` redemption keyed by the payment reference, row-locked so two students cannot take the last slot), signs the discounted total for Wompi and freezes the pricing snapshot in the intent.
3. When Wompi approves, the payment row stores `originalAmount`, `discountAmount`, `amount` (charged) and `tutorPayoutBase`; the redemption becomes `APPROVED` and is linked to the payment and the session — that is the per-user traceability the admin sees.
4. A declined payment releases the hold. An abandoned checkout stops holding the slot after 30 minutes on its own. A payment that arrives for an expired or released hold (a slow bank, or a student who minted several discounted intents) is honoured **only if the coupon's limits still hold** — the check re-runs under the coupon lock; otherwise the payment is refused, not booked, and flagged in Sentry for a manual refund (`COUPON_LIMIT_EXCEEDED`). One intent produces at most one payment (`INTENT_CONSUMED`).
5. If the coupon stops being valid between the preview and the payment (last slot taken, expired…), `create-intent` answers `409 COUPON_*`, the form drops the coupon and explains why.

Rules (enforced server-side, see `src/lib/services/coupon.service.js`):
- Code: 3–24 chars, letters/digits/`-`/`_`, case-insensitive (stored uppercase).
- Type: `PERCENT` (1–100 %) or `FIXED` (1 000–1 000 000 COP). The discount is capped so the charge never drops below **1 500 COP** (Wompi minimum) — except a **100 % coupon** ("cortesía"): the booking is free, `create-intent` books the session itself without opening Wompi (it cannot charge 0) and answers `{ free: true, session }`; the payment row is `paid` with `amount = 0`, `discountAmount = originalAmount`. A 100 % coupon is always `CALICO` (the admin form and the server refuse the others), so the tutor is still owed their share (80 %) of the list price. Decided 2026-10-11 to re-book a student whose approved payment was lost without charging her twice.
- Limits: optional validity window (`validFrom` / `validUntil`), optional total uses (`maxRedemptions`, counting approved uses + active holds), uses per user (default 1), optional "first session only" (no prior paid/pending payment).
- Who absorbs the discount — **three coupon types**:
  - `CALICO`: the tutor still receives 80 % of the **list price**; the whole discount comes out of Calico's commission.
  - `SHARED`: the tutor agreed to take part and receives 80 % of the **discounted amount**.
  - `SPLIT`: half each. The tutor receives 80 % of the list price **minus half the discount** (45 000 with 10 % → the student pays 40 500, the tutor gets 34 200 instead of 36 000).
- **First session of a student** (since 2027-1): 10 % off, `SPLIT`, once. It is the coupon `PRIMERA10` (`WELCOME_COUPON_CODE`), a normal coupon with "first session only" that an admin creates in Marketing → Cupones. The booking page asks the server on opening whether this student can use it and, if so, offers it with a button; it is never applied on its own. If the coupon does not exist or is off, nothing is shown.
  - The admin list says who paid for each coupon so far. A `SHARED` use costs the tutor the share that payment stored (85 % for uses before 2027-1, 80 % after), so the commission change does not rewrite old coupons.
- Unknown, deleted and inactive codes all answer "no válido" (the checkout cannot probe disabled codes). Expired / exhausted / already used are distinguished because those codes are shared publicly.
- A cancelled session does not release the use in this version (see backlog).

---

## 3. Tutor Flows

### 3.1 Tutor Application

Triggered from student profile page ("¿Quieres ser tutor?") or directly via `/tutor-application`.

Pre-application screen shows commitments (response time < 24h, subject mastery, professional conduct, approval process, camera on in every session). User must confirm to proceed.

Form fields:
- Motivation (free text)
- Subjects to teach (grid selector, minimum 1), with the experience in each one (optional; shown on the public profile)
- **Video link** (plan F9.5), required only for each course of the hardest level (`Challenging`): the applicant explaining a topic, on YouTube, Drive or any https link. Only the tutor and the admins see it
- **University grades** (plan F9.5), required: a PDF or a photo, 10 MB at most. Private file that only an admin opens
- Teaching assistant work (optional)
- WhatsApp number (with country code)
- Bre-B key (for receiving payments)

On submit: Calico team receives an email with the applicant's user ID and requested subject IDs. Application status shown on profile as "Solicitud en revisión".

### 3.2 Approval Process

See [PROJECT.md](../PROJECT.md) — Tutor Subject Approval section.

For tutors already approved via direct interview: they can notify Calico and be assigned directly without re-interviewing.

### 3.2.1 First Steps

Since 2026-12 (plan F9.4) a tutor has **"Tus primeros pasos"**: watch the two videos, read the rules, request courses, connect Google Calendar, publish a schedule, upload a photo, write the description and add the Bre-B key. All are required except the description, marked "Recomendado". The calendar step is left out once the tutor published hours by hand (connecting it is only another way to publish them). Each step is checked off from the saved data (a rejected course request, a past one-off block or a calendar Google disconnected do not count).

`firstStepsState` (`src/shared/tutors/onboarding.js`) decides which of its two states the tutor home is in:

- **First steps:** a required step is missing. The home is only the greeting, the sessions already booked and the requests to answer, and the steps, with "3 de 9 listos". One step is open at a time, the next to do, with its button; the done ones are folded at the end.
- **Normal home:** nothing required is missing. A tutor who already gave sessions and only lost the schedule or the calendar connection stays here, with one line that says what is missing (§3.3). When only the description is missing, the short "Escribe tu descripción" notice is shown after the sessions.

**New steps.** Each step says in `ONBOARDING_STEP_INFO` whether it is required and since when. One newer than the last semester restart is a small card on the normal home for whoever had finished the rest, with its last day if it has one; for the others, and after the next restart, it is one more step.

The **rules** step lists what every tutor must know: they set their own price, the first-session discount, the hours packages, cancellations and no-shows, and that every session is given with the camera on, especially review sessions (the page does not verify it). "Entendido" checks it off.

The **videos** (how to use the page, Calico's principles) go in `ONBOARDING_VIDEOS` (`src/shared/tutors/onboarding.js`); one without a link is not a step. Opening the link checks it off: the page does not know whether it was watched to the end.

**Semester restart** (plan F9.8). Schedules change every semester, so in Personas → Tutores an admin presses "Reiniciar semestre" (typing REINICIAR to confirm). It deletes the published hours of every tutor and makes the videos and the rules count from zero, so all the tutors repeat the first steps. Until a tutor watches the videos, reads the rules and publishes a schedule, they do not show in the students' search; their home says what is missing. Booked sessions, courses, prices, preferences and calendar connections do not change, each active tutor gets a bell notice, and the panel shows who is missing which steps. A second restart is refused for an hour. Until the first restart the tutors see no videos and no rules, only the other steps and the camera rule in one line, and nobody is hidden for them. An admin who is also a tutor can preview the home as a new tutor would see it ("Ver como tutor nuevo", in the same panel); the preview reads and saves nothing of theirs. Both videos are Calico's own, on Google Drive.

### 3.3 Managing Availability

Main page: week view (left) + pending/upcoming requests (right).

**Block types:**
- **Green blocks** — weekly recurring availability
- **Blue blocks** — one-off exceptions for a specific week

Per block: day of week, start time, end time (end must be after start). Blocks can be deleted at any time.

**Creating blocks.** On the week grid: with a mouse, a click on a free hour or a drag over several; with a finger, a tap (dragging keeps scrolling the page). The hours snap to half hours, last at least 1 h and stop at the blocks already there. The window then opens with the day and hours filled in, to confirm or change. The "+" of each day and "Agregar horario" open the same window without hours. A weekly block can be created on several days at once: a day that already has a manual block crossing those hours is left as it was and the window says which; if no day is free, nothing is saved.

Students can only book within published availability blocks. Tutors should keep availability updated.

**Visibility warning.** A tutor is only listed to students with a profile photo and at least 3 free hours in the next 7 days (see §2.1). While hidden, "Inicio" has a dot in the menu and the tutor home says in one line exactly why (no photo, no schedule published, fewer than 3 h free, or the semester's steps), with a button to where it is fixed. Both go away, without reloading, as soon as the photo is uploaded and the saved schedule reaches the minimum. Between 3 h and the recommended 10 h only the availability label of their profile says it.

### 3.4 Google Calendar Integration

Two distinct integrations exist and run in parallel. They are independent — one does not require the other.

---

**A. Calico central calendar (automatic — no tutor action needed)**

Calico operates its own Google Calendar via a long-lived admin OAuth token (`GOOGLE_ADMIN_REFRESH_TOKEN`). This is always active regardless of whether the tutor has connected their personal calendar.

- When a session is **accepted**: Calico creates an event on its central calendar. Both tutor and student receive a Google Calendar invite by email. A Google Meet link is auto-generated and included. A 30-minute popup reminder is set.
- When a session is **cancelled**: Calico patches the event status to `cancelled`, prepending `[CANCELADA]` to the title. The event is kept in calendar history — it is not hard-deleted.

Event content:
- Title: course name and session context (set at booking time)
- Attendees: tutor email + student's `meetEmail`
- Timezone: `America/Bogota`
- Guests can see other guests; guests cannot modify the event
- Invitations (`sendUpdates`) are **not** auto-sent by the Calendar API — attendees receive Calico's Brevo email instead

**Important caveat:** The admin refresh token only stays valid long-term while the OAuth consent screen is published in "In production" mode. In "Testing" mode Google expires it after ~7 days, requiring manual regeneration via the OAuth Playground.

**Meet access:** right after creating the event, Calico sets the Meet's access type to `OPEN` through the Meet REST API, so anyone with the link joins without knocking (otherwise the knock goes to the Calico admin account, which is never in the call). This needs the Google Meet REST API enabled in the Cloud project and a refresh token granted both `https://www.googleapis.com/auth/calendar` and `https://www.googleapis.com/auth/meetings.space.settings`. If the scope is missing the session is still booked and a `open_tutoring_meet_access` warning goes to Sentry. Already-created sessions: `pnpm calendar:open-meets` (dry run) then `-- --apply`. Group events (paid repasos) are **not** opened: their Meet keeps the default access, so people knock and someone signed in with the Calico calendar account admits them.

---

**B. Tutor personal calendar sync (opt-in)**

Tutors can optionally connect their personal Google account so Calico can read their existing calendar events as availability blocks.

**The Disponibilidad screen** (`/tutor/disponibilidad`): a line with the state (Google Calendar, longest session, hours a day), "Configuración" and one calendar of the week. On a computer it fits the window and the hours scroll inside; on a phone it shows one day with the week on top.
- **Three kinds of block:** free (dashed border = only that date), booked (pending and accepted sessions) and, in `busy` mode, taken by Google. Touching a free space, or dragging with a mouse, creates hours, on one or several weekdays; touching a free block changes or removes the **whole** block, even when a booking or an event splits it; touching a booking opens its detail. The list of past and coming sessions lives in "Mis sesiones".
- **"Configuración"** (`/tutor/disponibilidad/configuracion`, a page of its own) holds longest session, hours a day, group size, packages, the Google connection with its calendars and mode, and the colours of the free hours. One button, in sight while there is something to save, saves only what changed; following a link with unsaved changes asks first. Saving the calendar choice goes back to Disponibilidad, which publishes the hours. "Mi perfil" shows a read-only summary that links here.
- **"¿Cómo funciona?"** explains it in three steps, always available.

**Setup flow:**
1. Tutor clicks "Continuar con Google" in "Configuración"
2. Google OAuth consent screen opens (users may see "Google hasn't verified this app" — expected during verification; click "Continuar" to proceed)
3. On return, with nothing else to press: a tutor who already chose their calendars is synced at once with what they had (reconnecting is enough); otherwise "Configuración" opens and asks **what their events mean** (see modes below; `busy` is recommended and preselected), **which calendars** to read (one or several) and, in `busy` mode without weekly hours yet, **between what hours they could teach** (Monday to Friday, 8:00 a. m. to 8:00 p. m. by default). "Guardar y publicar" saves everything (`PUT /api/calendar/sync-settings`) and syncs: the schedule is published with no further step.
4. From then on the availability follows Google by itself (see "When it syncs"); "Sincronizar" applies a change right away

**When it syncs:** on return from Google, when the window is saved, when a manual block changes in `busy` mode, with the button, **once a day** for every connected tutor (`GET /api/cron/sync-calendars`, 05:00 Bogotá) and **right before a booking is charged** if the last good sync is over 2 minutes old (`refreshBeforeBooking`, used by Wompi checkouts and package bookings). That last one waits for Google 6 s at most: if it fails, the booking is checked against the last availability known. A tutor whose Google connection was revoked is not synced until they reconnect.

**Which calendars are read:** the ones selected in the window (`schedules.calendarSyncIds`; `syncCalendarIdsOf` also covers tutors who chose one before several were possible). In `busy` mode an hour is free only if it is free in all of them. If one cannot be read, the sync fails and the published availability stays as it was (`CALENDAR_READ_FAILED`). Calendars of another Google account must be shared with the connected one. If none is selected the sync button opens the window; on the server, Calico looks for a calendar named `disponibilidad` (case-insensitive) and otherwise falls back to the primary calendar. Only the next 60 days are read, and only event **times** — titles, descriptions and other metadata are never stored. Events are read in the tutor's timezone (`schedules.timezone`).

**Sync modes (`schedules.calendarSyncMode`):**

- **`available` — "Solo agéndenme en los eventos que yo cree"** (column default). Every event in the selected calendar is imported as an availability block (recurring event instances become one weekly block; single events become one-time blocks on their date). Manual blocks stay as they are and are published alongside.
- **`busy` — "No me agenden cuando tenga eventos"** (recommended). The tutor's **manual blocks are the base** (working hours); the window creates the weekly ones the first time and never overwrites them, and the server refuses this mode without them. The sync subtracts the Google events from that base for each of the next 60 days and stores the remaining free time as one-time `calendar_sync` blocks. **The base is not published on its own**: students, booking validation, the course calendar and the admin availability status only see the computed blocks. Consequences:
  - Without manual blocks (the tutor deleted them) the sync publishes nothing and the UI shows a warning with a button that opens "Configuración".
  - Creating, editing or deleting a manual block re-runs the sync automatically so the published availability follows the new base.
  - Free remainders are snapped to the slot rules (start/end on an allowed minute mark, at least 1 h); shorter gaps are dropped.
  - Events marked "Free" in Google (`transparency: transparent`) and invitations the tutor declined are ignored; all-day events block the whole day; events crossing midnight block both days.
  - In the tutor's calendar the computed blocks are the free hours, and what the base has besides them is drawn hatched as "Ocupado por Google" (an event, or a remainder under 1 h). That part is not edited in Calico and says so, with a link to the base; touching a free part edits the base. It is only drawn from today to the last day published: on other days the base is shown as free.
  - Disconnecting Google Calendar pauses the mode (`busy_paused`) so the manual blocks become visible again; the first good sync after reconnecting puts it back in `busy` (`chosenSyncMode`), so the events are never published as hours to book. It also deletes the tutor's `calendar_sync` blocks: without a connection nothing can refresh them, and they would linger as stale availability duplicating the manual blocks.
  - Overlap validation only compares blocks of the same `source`: a manual block never collides with its own synced copy (in `available` mode) or with a block derived from it (in `busy` mode).
  - In the tutor's week grid, blocks that overlap at the same time are laid out side by side in lanes (like Google Calendar) so none of them is hidden under another. In `available` mode a block that came from Google can be changed, but the next sync puts it back as it is in Google, and its window says so.
  - The tutor's week grid shows 06:00–22:00 by default and widens automatically to fit any block outside that range.

**What sync does:**
- Reads the events of the selected calendars
- Atomically replaces the tutor's `calendar_sync` blocks; manual blocks are never touched
- Returns: new blocks added, blocks removed, unchanged blocks, total, mode, and (busy mode) how many base blocks were used

**Error states handled in the UI (inline, no browser alerts):**
- `CALENDAR_READ_FAILED`: one of the calendars could not be read; the schedule did not change
- `CALENDAR_NOT_FOUND`: shown inline — tutor is told to create a calendar named "disponibilidad"
- Token expired: a notice with "Volver a conectar", which opens "Configuración"
- OAuth denied / callback failure: redirect to `/calendar-error` with error details

**Fallback (no Google Calendar):**
Tutors who do not connect their calendar add blocks manually via "Agregar horario". Both methods are fully supported and independent.

### 3.5 Managing Subjects

From `/tutor/materias`:
- Request new subjects (same review process as initial application, labeled "Tutor Existente"). The video link is required for a course of the hardest level, as in the application (plan F9.5); courses they already have do not change
- **Request from a notice** (plan F9.2): the "students are waiting for this course" email and bell notice open `/tutor/materias?pedir=<course>`, with the request window already open on that course (checked and searched). If the tutor already has it, nothing opens. The bell notice is shown in the tutor's language
- Tabs: **Todas**, **Aprobadas**, **En revisión**, **Pausadas** (only with paused subjects), **Rechazadas**
- Each subject card shows its state and, once approved, the tutor's price next to the recommended one, what they get per hour, and their experience. A pencil next to the price changes it and a small button pauses or resumes the subject. The ⋯ menu has the rest: edit the experience and open the evidence; on a request under review or rejected, withdraw it. The Calico commission is explained once, above the cards
- "¿No encuentras la materia que quieres?" is one line with a link, the same here and in the student's search
- **Pause a subject**: a tutor who stops teaching an approved subject pauses it and resumes it whenever they want, with no admin involved, because the approval is kept. While paused, students neither find the tutor under that subject nor see it on the tutor's profile, and a booking for it is refused before any charge. A tutor whose subjects are all paused leaves the list of tutors. Sessions already scheduled stay as they are. A payment already under way when the subject is paused is still honoured, with a warning in the logs. Resuming notifies the students waiting on that subject (Avísame). Admins see the subject as `Paused`: they can reject it, which ends the approval, but only the tutor can turn it back on.

### 3.6 Accepting / Canceling Sessions

Pending requests appear in the availability page sidebar.

- **Cancel** — the student who booked can cancel until the session starts; the tutor, up to 6 hours before. After the start nobody cancels: see "No llegó" (§2.2.3)
- **What goes back** (since 2027-1, `src/shared/sessions/cancellation.js`), on what the student really paid, group surcharge included:

| Who and when | Student | Tutor | Calico |
|---|---|---|---|
| Student, 1 hour or more before | 95 % | 0 | 5 %, which covers the Wompi fee |
| Student, less than 1 hour before | 45 % | 40 % of the price before a coupon Calico absorbs | The rest, and pays Wompi |
| Tutor (≥ 6 h) or Calico (any time) | 100 % | 0 | Loses the Wompi fee |

- The dialog says the exact refund before confirming, and warns in the last hour. If that hour begins while the dialog is open, nothing is canceled: it shows the new amount and asks again. With nothing paid (100 % coupon, unpaid manual session) no refund method is asked
- When the tutor or Calico cancels, the student picks the refund method from Mis sesiones
- The refund waits in Dinero → Devoluciones with its exact amount and percentage until an admin transfers it. The tutor's 40 % can be paid right away, and the tutor is told the amount
- Sessions canceled before this rule keep a full refund and owe the tutor nothing
- Every paid session waits for its tutor to confirm it: see §2.2.5

### 3.7 Payments & Statistics

`/tutor/statistics` ("Ingresos"; `/tutor/pagos` redirects here) shows what the tutor earned, what Calico owes them and how it goes:
- **One calculation:** the payments are read once. Metrics, chart and history come from the same filtered list, so they always add up to the same (`src/app/tutor/statistics/_lib/income.js`).
- **Day of a payment:** the day its session is given, in Bogotá time, as in the tutor home and the admin metrics. Not the day the student paid.
- **Filters:** week (Monday to Sunday), month, semester (January to June, July to December; the default), all, or custom dates, plus the course.
- **Next payment:** what Calico owes the tutor today, the same figure the admin sees in "Pagos a tutores": the student paid, the session happened and it was not transferred yet. The filters do not change it.
- **Earnings:** what was already received plus what is owed. Sessions still to come, canceled in time or not collected count for neither.
- **Sessions and hours:** those given and paid. A late cancellation adds to the earnings but is not a session given.
- **Rating:** the average of the reviews received in the period, for the chosen course.
- **Comparison:** each metric against the period before, of the same length. Not shown for "all" nor when that period had no earnings.
- **Chart:** earnings per week (month, or custom dates up to 92 days) or per month. Tapping a bar filters the history to its days; "Quitar filtro" clears it. With fewer than two bars with money it is not shown.
- **History:** day, course, student, the tutor's share, and where the payment stands with its explanation: **Pagado** (with the transfer date), **Por pagar**, **En revisión**, **Por dictar**, **Sin cobrar** (a manual session the student has not paid), **Cancelada** or **Fallido**.
- The tutor's share is the one stored on each payment: 80 % of the tutor payout base since 2027-1 (85 % before), plus half of a group surcharge (the base is the list price, or the discounted amount when the student used a coupon the tutor agreed to share; Wompi fees deducted from Calico's share). The history shows the commission each payment had (15 %, 20 %, or the blend of a group session, marked as such) and flags shared coupons
- Payout to Bre-B key on withdrawal request

---

## 4. Admin Flows

### 4.0 Admin navigation map

The admin panel (`/home/admin`) has nine menu entries. Variants of a task are sub-tabs (`?tab=`) inside their section, never menu entries. Routes of sections that were merged still work: `next.config.mjs` redirects them to the sub-tab.

| Entry | Route | Sub-tabs | Replaces |
|---|---|---|---|
| Inicio | `/home/admin` | — | Queues with something pending are cards; queues that are up to date sit in one compact row, each with its link. The pulse reads the same endpoint as Métricas. |
| Tutorías | `/home/admin/tutorias` | Todas · Paquetes · Registrar manual · Pagos sin reserva | The only list of tutoring sessions; accepts `?from=&to=` (Bogotá days, inclusive) and `?search=`. Paquetes: the prepaid packages bought on the page (refund, change tutor). |
| Repasos | `/home/admin/eventos` | per repaso: Inscritos · Pagos · Material · Encuesta (`?tab=` opens one) | — |
| Personas | `/home/admin/users` | Directorio · Tutores · Solicitudes · Reclutamiento · Seguimiento | Usuarios + Tutores (`/home/admin/tutors`). Solicitudes = tutor applications + courses an approved tutor asks to teach (was Materias → Solicitudes de materia). Seguimiento = rejections and cancellations per tutor (see 4.1). |
| — one person | `/home/admin/users/[userId]` | Actividad · Tutor | The single ficha: `/home/admin/tutors/[userId]` redirects here with `?tab=tutor` (application, courses, availability, suspend). The Tutor tab shows only for tutors or people who applied. |
| Materias | `/home/admin/courses` | Catálogo · Sugerencias | — |
| Dinero | `/home/admin/finanzas` | Resumen · Pagar a tutores · Devoluciones · Movimientos · Configuración | Finanzas + Pagos a tutores (`/home/admin/payouts`). Devoluciones also lists the repasos with refunds pending. A paid payout shows its account, who recorded it and its proof. |
| Marketing | `/home/admin/marketing` | Redes sociales · Cupones · Noticias | Posts (`/home/admin/posts`), Cupones (`/home/admin/coupons`), Noticias (`/home/admin/news`). A post's detail stays at `/home/admin/posts/[slug]`. The list loads no images. |
| Métricas | `/home/admin/dashboard` | Resumen · Recompra y rentabilidad | Métricas + Crecimiento (`/home/admin/growth`). |
| Auditoría | `/home/admin/audit` | — | — |

The sections below describe each flow; where a heading still names an old route, the table above says where it lives now.

### 4.1 Tutor Moderation

**Pending applications** (`/home/admin/tutors` → Pendientes tab):
- View applicant profile: motivation, grades ("Ver notas"), teaching assistant work, requested subjects with their experience and video. Applications older than the grades and video rule say so
- Checkboxes to select which subjects to approve (all pre-selected by default)
- Approve: selected subjects → `Approved`, rest → `Rejected` automatically
- Reject: requires written reason

**Active tutors** (Activos tab):
- Search by name/email
- Availability traffic light per tutor (free hours in the next 7 days) plus a red "No visible para estudiantes" badge on hidden tutors (under the 3-hour listing minimum, or without a photo: then also a "Sin foto" badge, or without this semester's videos and rules: "Le faltan los primeros pasos"), and the date of the last schedule reminder sent. The tutor detail says whether the photo, the hours or both keep them hidden
- **Schedule reminder (bulk):** "Recordar horario a N tutores ocultos" → confirmation → sends every active tutor hidden for lack of hours an email (Brevo template 16) and an in-app notification asking them to publish availability. Tutors hidden only for the missing photo are not counted nor sent the reminder (it is about the schedule); tutors reminded in the last 3 days are skipped; the result shows sent / skipped / failed
- View tutor detail: profile, per-subject status, rating, session count
- **Schedule reminder (single):** on a hidden tutor's detail page, "Enviar recordatorio por correo" sends the same email + notification to that tutor, with no cooldown
- Suspend: requires reason → sets `isActive = false` and cancels the tutor's pending and scheduled sessions that have not started: the Calendar event is deleted, the students get the cancellation email and notification, and paid ones show up in Finanzas → Devoluciones (the student picks the refund method from their history). The tutor only gets the suspension email. The result says how many were canceled and anything left to fix by hand

**Recruitment** (Personas → Reclutamiento): one row per course with students waiting on "Avísame", courses nobody offers first. Since 2026-12-22 (plan F9.2), each course with no visible tutor has a **"Avisar a N tutores"** button: after a confirmation that says how many tutors, which course, how many students wait and the margin, it emails and notifies in the bell every approved, active tutor of that course's career (their own major, or they already teach another course of it) who does not have the course yet in any state (approved, requested, paused or rejected), asking them to request it. Nothing is automatic. The same tutor is not written to again about the same course for 7 days (`COURSE_RECRUIT_COOLDOWN_DAYS`); about another course they can be, but **a tutor gets at most one of these notices per day** (Bogotá day), whatever the course. The button only counts those who can be written to today, and the row says how many can be from tomorrow. The row shows the date of the last notice, and "Ya se les avisó a todos" / "Nadie de la carrera para avisar" when nobody is left. The server checks again that the course still has students waiting and no visible tutor. The result shows sent / skipped / failed, and it is logged in Auditoría (Tutores group). The email is Brevo template 23; if it were ever unset, the button would answer "Falta configurar la plantilla del correo en Brevo" and send nothing.

**Follow-up** (Personas → Seguimiento, since 2026-12-22, plan F9.1): a read-only report for talking with a tutor; nothing is automatic and nobody is suspended by it. The team's rule: **5 rejections, or 3 between cancellations and no-shows**, means the team talks with the tutor first. Per semester in Bogotá time (January–June, July–December), with the current one by default, the previous one, or "Todo". One row per tutor who has a rejection, a cancellation or a no-show in the period, those who reached the rule first, with sessions held, rejections, cancellations, no-shows and the status "Hablar con el tutor" (which of the two limits) or "Por debajo del límite"; a suspended tutor is marked. "Ver" opens each case: date, course, session date and reason, and whether it was cancelled through Calico. What counts:
- **Rejections:** sessions the tutor declined or did not answer in time (status Rejected), dated when they were booked (there is no rejection date). Tutors confirm or decline every paid session (§2.2.5).
- **Cancellations:** only those charged to the tutor: the tutor cancelled it, or an admin cancelled it saying the tutor asked. Those Calico cancels on its own (including the suspension of a tutor), payment rollbacks and test courses do not count.
- **No-shows:** the ones an admin confirmed (§2.2.3), dated by the session. A refunded no-show counts once, as a no-show and not also as a cancellation.

**Who asked to cancel** (Tutorías → a session → Cancelar): the form asks "¿Quién pidió cancelar?" — **Calico** (default) or **El tutor**. If the tutor asked, the cancellation is charged to the tutor (`cancelled_by` = tutor, so it counts in Seguimiento), the students' bell says "<tutor> canceló tu tutoría de X" and the tutor's "Calico canceló la tutoría de X, como lo pediste"; Auditoría keeps which admin did it and who asked. Everything else (email, Calendar, refund) is the same as a Calico cancellation.

**Suspended tutors** (Suspendidos tab):
- Reinstate: reactivates tutor

All actions create a row in `admin_audit_log` with admin ID, action, target, payload, and IP.

### 4.2 Dashboard Metrics (`/home/admin/dashboard`)

KPIs (refreshed on demand or with 5-min TTL cache):
- Sessions this week (completed)
- Calico net revenue this month
- Active tutors (last 30 days)
- Pending applications

Charts:
- Session series (12 weeks): completed / canceled / upcoming. An accepted session counts as completed once its end time passes, in the series, the sessions KPI and the rankings, because no screen marks a tutoring session as Completed. Money still requires a paid payment.
- Revenue series (12 months): gross

Rankings (7d / 30d / 90d selector):
- Top courses by sessions
- Top tutors by sessions held + rating

### 4.3 Growth Analytics (`/home/admin/growth`)

**Repeat-purchase metrics** (segmentable by career):
- Overall re-purchase rate
- Same-tutor re-purchase rate
- Median days between sessions
- Average ticket: recurring vs new students

**Retention cohorts** (by first-session month, 12 months):
- % of students who returned within 30 / 60 / 90 days

**Course profitability** (segmentable by department):
- Gross revenue, Calico net, net per session, margin
- Red flag: courses where price < break-even (~$4,945 COP at 20 %)

**Active users by last-seen** (7-day window):
- Active tutors count
- Active students count
- Powered by `User.lastSeenAt` — updated on login and on every `/api/auth/me` heartbeat (throttled 30 min)

Each metric has a tooltip explaining what it measures, how it is calculated, and actionable thresholds.

### 4.4 User Directory (`/home/admin/users`)

Tabs: Todos / Estudiantes / Tutores / Admins / Suspendidos. Searchable by name or email.

User profile shows:
- Identity: email, phone, career, Bre-B key (if tutor), join date
- Student KPIs: sessions attended, subjects, unique tutors, avg rating received
- Tutor KPIs: sessions given, subjects taught, avg rating, gross earned, Calico's cut, tutor payout
- Monthly activity chart
- Recent sessions (last 10)

Sensitive fields (`passwordHash`, `verificationToken`, `resetToken`, `otpCode`) are never exposed.

### 4.5 Audit Log (`/home/admin/audit`)

Paginated table (25/page) of all admin actions. Filterable by action type and date range.

Columns: date, admin, action (color-coded by type), target, payload preview, IP.

The log is **immutable** — no UPDATE or DELETE is permitted on `admin_audit_log`.

### 4.6 Coupons (`/home/admin/coupons`)

Sidebar group "Finanzas y operación". Admins can:
- **List** coupons with filters by computed status (active, scheduled, inactive, expired, exhausted, deleted) and search by code. Each row shows discount, who absorbs it, validity, uses vs limit (plus active holds), and the cost of the discount split between Calico and tutors.
- **Create / edit** (same form): code, description, type and value, who absorbs, usage limit, uses per user, first-session-only, validity window, active flag. A live example on a 60 000 COP session shows the discount, what the student pays, what the tutor receives and what is left for Calico — and warns when Calico would go negative. The code is locked once the coupon has uses.
- **Activate / deactivate** without losing history.
- **Delete**: soft-delete when the coupon has uses (history kept, hidden from the default list), hard-delete otherwise.
- **See uses** ("Ver usos"): every redemption with user, date, status (approved / reserved / hold expired / released), session, list price, discount, paid amount and who absorbed it.

Every mutation is written to the audit log (`COUPON_CREATE` / `COUPON_UPDATE` with before-after / `COUPON_DELETE`).

The revenue dashboard, the payouts page, the profitability table and the user detail expose the discounts alongside the charged volume; tutor payouts are always computed on the tutor payout base.

### 4.7 Manual Sessions (`/home/admin/manual-sessions`)

Sidebar group "Finanzas y operación". For tutoring sessions arranged outside the app, with someone who may or may not have an account. Each answer unlocks the next:

1. **Course:** searched by name, code or alias.
2. **Tutor:** only those offering that course today.
3. **Student:** the email is required. Typing 3 or more characters searches the people on file by email or name and lists them marked **Ya registrado** or **Sin cuenta**; choosing one fills the email.
   - **With an account:** the page shows who it is and the contact on file, and asks for nothing else. The session goes to that account, shows up in the student's history and they can review it. A WhatsApp tag or a phone the account lacks can still be added; the phone of an account is never replaced.
   - **Without one:** a phone, a WhatsApp tag or both are required. There is no name: the student stays `Anónimo`. They cannot log in, so they cannot review the session. A phone that belongs to an account also sends the session to that account, and the confirmation says so.
4. **Date, start time and duration:** only that tutor's free slots, with the same rules as a student booking, and only the durations (60, 90 or 120 min) that fit. Sessions cannot be registered in the past.
5. **Amount:** not typed. The tutor's price per hour for that course × duration.

Registering creates the session as accepted with its Meet link and emails the link to the typed address and to the tutor. If an email or the calendar event fails, the session stays and the page says what to do by hand.

**Hours packages** (manual sessions only). When a student agrees on several hours with the same tutor in the same course, the form offers **Paquete de horas**: create a new one with the agreed hours (with the first session) or pick an active one of that same student, tutor and course. The agreed hours set the tier, on the list price of each session:

| Agreed hours | Student discount | Who puts it |
|---|---|---|
| up to 2 | none (no package) | — |
| 3–5 | 10 % | all the tutor |
| 6–11 | 15 % | all the tutor |
| 12 or more | 20 % | 15 % tutor, 5 % Calico |

These are the 2027-1 tiers. Each package stores its own when it is created, so earlier ones (6–10 h: 15 %, half each) keep theirs.

**What the student sees:** the booking page shows the three tiers with the tutor's price per hour for that course and a button to buy one (`PackageOffer`). It does not appear with a tutor who does not agree.

**Prepaid packages** (bought on the page). A session booked on one moves hours, not money: canceled 1 h or more before, or by the tutor or Calico, its hours return to the package; canceled in the last hour, or when the student does not come, they are spent and the tutor is paid in full. When the tutor does not come the hours return and there is no 30 % commission, because no money is refunded. A session can only be moved to a time before the package expires (Calico can move it later). 30 days before the expiry the student is told; 3 days after it the package is closed and what was not used stays with Calico. Unused, the student can give it back: 100 % in the first 5 business days after the purchase (right of withdrawal, art. 47 of Ley 1480 de 2011; Colombian holidays do not count), 95 % later; when the tutor cannot go on, an admin refunds 100 % of the hours left or gives them to another tutor, both from Tutorías → Paquetes once the booked sessions are canceled. In Dinero the purchase enters cash once, the day it is paid; it becomes profit hour by hour, and what nobody used counts the day the package closes. Its refunds are recorded in Dinero → Devoluciones (see [finance-ledger.md](finance-ledger.md)).

**Packages on the page:** there is no page of packages. Opening a course asks "¿Cuántas horas necesitas?" above its calendar (`CoursePackages`): from 3 h on the package of those hours applies by itself and lists only the tutors who accept packages, have a price and have published hours, each with the total already discounted; choosing one opens `/home/paquetes/comprar?tutorId=&courseId=&hours=`, which shows the total and pays with Wompi. With 1 or 2 h the student books in the calendar, which does not change. The box is hidden when no tutor of the course can sell one. The landing and the student's home show the discounts (`PackageHighlight`) and send to choose a course. How they work opens in a window (`PackageHowButton`), never a page. `/home/paquetes`, and the purchase without a tutor, redirect to the courses. There is no list of the student's packages: on the booking page, a student with hours for that tutor, course and length sees how many are left, books on them by default and can choose to pay the session apart. Refunds are asked for on WhatsApp and an admin does them (Tutorías → Paquetes closes the package for 100 % of the hours left; when 95 % applies, the amount is changed when recording it in Dinero → Devoluciones); `POST /api/packages/[id]/refund` still exists without a screen. The same rules are section 7 of the terms (`termsOfUse.s7`), which the purchase checkbox links to (`/terms-and-conditions#paquetes`): change `packages.rules.*` and that section together.

**A tutor who does not agree:** in Disponibilidad → "Configuración", next to their other booking preferences, the tutor reads the three tiers and picks "De acuerdo" (default) or "No estoy de acuerdo"; their profile shows the choice. With a tutor who does not agree the form does not offer "Crear paquete nuevo" and says why, and the server refuses it too. The packages they already have go on until their hours are used.

Calico's commission (20 % since 2027-1) applies afterwards on the tutor's base (list − the tutor's part of the discount). Wompi, 4x1000 and IVA do not change. A session cannot exceed the hours left, and a package cannot be combined with a coupon. Sessions are added as they get a schedule; canceled ones do not use hours. **Closing** a package records the hours taken: if they fall into a lower tier (e.g. 8 agreed, 4 taken → 10 %), the student owes back the difference in discount, recorded in Finanzas as other income once paid; the tutor payout does not change. 8 agreed and 6 taken stays in the 15 % tier and owes nothing, and neither does a package whose agreed hours were all taken, whatever the tiers are by then.

The student pays outside the platform once the session is over, so the payment starts **pending**. The list below the form shows every manual session; uploading the screenshot of the payment (PNG, JPG or WebP, up to 10 MB) moves it to **paid** and a session that already ended to **Completed**, and only then does it count as revenue and credit the tutor. There is no other way to mark it paid. A paid session offers "Ver comprobante"; a canceled one does not take a proof. Each row also opens the session's study material (see 2.3.1).

### 4.8 Tutor Payouts (`/home/admin/payouts`)

Sidebar group "Finanzas y operación". A tutor is owed for a session once **the student paid and it already happened**, whichever way the student paid; canceled sessions (except the 40 % of one the student canceled in the last hour, payable right away) and ones still to come stay out, and so does a manual session waiting for its proof. A session that ended counts even if nobody marked it Completed.

- **Por tutor:** what to transfer to each tutor, with their key, the date of each tutoring session (oldest first), how many payments of each type, and "mark all as paid".
- **Detalle por pago:** one row per payment with the date and time of the tutoring session, its type (**Wompi**, **Manual** or **Cortesía**, a 100 % coupon), what was charged, what the tutor gets and whether the tutor was paid (**Por pagar** / **Pagado**, with date and note). Filters by payout state and by type. Each pending row can be marked on its own.
- A session with an undecided "No llegó" report is not listed nor payable until an admin decides it. The payment that carried a no-show penalty says so and how much it took (§2.2.3).

Marking is an audit-logged record of a transfer made outside the platform; a payment already marked keeps its original date. Calico's net discounts the Wompi fee only on real Wompi charges.

---

## 5. Notifications

In-app notification bell (header). Types:
- New session request (tutor)
- Session to confirm (tutor); confirmed, or declined or not answered, with the way to book it again (students; §2.2.5)
- Session canceled (both parties)
- Reminders
- Group sessions: invitation received (opens the invitation), invitation accepted / declined (organiser), a student joined or left the group (tutor, organiser)
- Change of time by agreement: proposal received (whoever must answer), accepted / declined (whoever proposed), withdrawn (whoever had to answer), session moved (guests of a group session). All open the session detail
- "No llegó": you were reported as missing (tutor, or the student who booked), and what Calico decided (both). They open the session detail
- Session chat: someone wrote while you were not in it (opens the chat); for admins, a message that may share a contact or an outside payment (opens Tutorías filtered by chat alerts)
- Schedule reminder "Publica tu horario" (tutor) — created only when an admin sends the availability reminder and the email went out; clicking it opens the availability page. Its timestamp is what the admin panel shows as "last reminder sent". The text names the address the email went to and where to look for it: Gmail users are told to check the **Promociones** tab (where these HTML emails usually land, without a push notification); everyone else is told to check Promociones or Spam

Notification center: mark individual or all as read.

---

## 5b. Events (group repasos)

Design: [`../superpowers/specs/2026-10-03-eventos-design.md`](../superpowers/specs/2026-10-03-eventos-design.md). Rollout and QA: [`../ops/events-rollout-and-testing.md`](../ops/events-rollout-and-testing.md).

### Student flow
- Public listing `/eventos` (also served at **`/repasos`**, the URL printed on posters and their QR codes; a `?ref=` on the listing is carried to every event link) and shareable page `/eventos/[slug]` (OG preview, no login). Shows tutors, date/time (America/Bogota), price, modality, remaining early-bird spots. The meeting link is never public: only `Confirmed` registrants (and tutors/admins) see it. Hidden events (`isListed = false`) are reachable only by link; `Draft` is 404; `Canceled` shows a banner.
- A full account (verified email) is required. "Register" without a session stores the pending action (45 min) and goes through login/registration, returning to `?inscribir=1`, which opens a confirmation step (price, discount, marketing opt-in checkbox unchecked by default; sets `marketingOptInAt`). It never registers silently. `?ref=<source>` is stored on first creation.
- Free events register instantly (idempotent). Paid events open the Wompi widget; the charge is computed on the server. A hold lasts 30 minutes; declined/abandoned payments stay `PendingPayment`, and Wompi `PENDING` (PSE/Nequi) shows a "payment in progress" notice instead of inviting a second charge.
- Confirmation email (with `.ics`) on every newly confirmed registration. Registration is open until `endsAt` (the end of the last session on a multi-day repaso), so a student can still join for the remaining days; cancelling a registration closes at `startsAt`. There is no capacity limit.
- **Approval events** (`requiresApproval`, for repasos paid by bank transfer): "Request a spot" creates a `PendingApproval` registration at the event's informative price — no Wompi, no email yet. A phone number is required (the team arranges the payment there): signup leaves it optional, so a profile without one is asked for it in the confirmation step, once, and it is saved to the profile. The team contacts the student to arrange the transfer and an admin approves (→ `Confirmed`, confirmation email with the link + `.ics`, only if the event has not ended) or rejects (→ `Rejected`, no email; the student sees "not approved" and cannot request again). Approval can be reverted (reject a `Confirmed` row) and a rejection too (approve a `Rejected` row). Pending and rejected registrants never see the meeting link. A pending request can be withdrawn (never refundable); an approved one follows the normal cancellation rules. Early-bird is not allowed on approval events.
- An event's own tutors cannot register for it (`EVENT_TUTOR`; they get the link from "My events"), and the survey never asks anyone to rate themselves, so a tutor can never review themselves.
- Cancellation: only `Confirmed` (or a `PendingApproval` request, withdrawn), before `startsAt`. **≥ 6 h before start** and paid: refund method + details required and a refund is queued for admin. **< 6 h**: cancellation allowed, no refund (the UI warns first). Calico cancelling the event refunds everyone.
- After `endsAt` the survey opens (also via `?encuesta=1`): "Did you attend?" → "How did you hear about it?" for everyone (social media, a friend or classmate, Calico ads — poster, email, website —, the course group chat, or other with an optional "where?") → if yes, event stars (1–5), "Would you recommend it to a friend?" (yes / maybe / no) and per-tutor stars with an optional comment (≤ 1,000). The admin Survey tab shows the counts of both questions and the "other" answers. Answers become `Review` rows (title of the event shown on the tutor profile) and count toward the tutor's rating. Every review, from a session or a repaso, shows the month and year it was rated (not the day), and "Recent" puts the newest first.
- **Multi-day repaso — one survey per day**: when a repaso is split over several days, each day has its own short survey, open from the end of that day ("Did you attend day N?", the day's stars and, if yes, stars and an optional comment per tutor; no marketing questions). Each day's reviews go to the tutor's profile, so a student reviews each tutor once per day. Between two days the event page offers the survey of the day that ended above the link for the next one, and the home popup asks for the first ended day not answered. The admin Survey tab has one button per day.
- **Rating the material**: whoever can open the material of a repaso can also give 1 to 5 stars to all of it, under the list; optional and changeable. The admin sees the average in the Material tab, and each tutor in "Mis sesiones" next to the repaso once someone rated it. Students never see the average.
- **Study material**: admins add files or links to an event (Material tab). A `Confirmed` registrant sees how many materials there are and gets them **only after answering the survey** (either answer to "Did you attend?" unlocks it). On a multi-day repaso the material is a single package: it opens with the survey of every day that already ended and **locks again when the next day ends**, until that day's survey is answered. So what is uploaded after day 1 (day 2's PDF, the final version, the recording) only reaches whoever answers day 2: upload each day's material when that day ends, since what was already downloaded cannot be taken back. Each download is a 5-minute presigned S3 link; rejected, canceled or pending registrants never get it. Besides uploading a file, an admin can choose the PDF of a presentation from Admin → Posts: it is a reference to the same S3 object, not a copy, so publishing the post again updates what students download and removing the material leaves the file in the post. A post used as material cannot be deleted until it is removed from those events. An admin can also add a link (the recording, a Drive folder…) with a name: same gate, and the student sees where it goes and opens it in a new tab. Calico controls who sees the link, not who can open it: that depends on how it is shared where it lives, and unlike a file download it does not expire.
- **Attendance link** (free events that already ended, for repasos held without prior sign-ups): an admin generates a private link, `/eventos/[slug]?asistencia=CODE`. A visitor without a session is offered "Create my account" / "I already have an account" and comes back to the link after email verification, even when the email is opened in another browser (the verification link carries the target). A logged-in visitor becomes a `Confirmed` registrant at 0 (`source = 'asistencia'`; no confirmation email, and a canceled registration is revived) and goes straight to the survey, which then unlocks the material. So "how many attended" is what the survey answers say, self-reported: anyone holding the link can join, and whoever attended but never opens it is not counted. The event's own tutors cannot join. Closing the link makes it stop working; generating another one gives a different code.
- A home popup shows one pending item (event surveys first, then the existing 1:1 session review), at most once per day per device, never expiring until answered. Home cards: "your upcoming events" and "events you might like".

### Early-bird
Configurable on paid events: the first X active registrants (Confirmed, or PendingPayment with a hold < 30 min) get Y % off. Cancelled registrations free their slot. If a payment is approved after its hold expired and slots are gone, the discounted price is honoured and the payment is flagged `EARLY_BIRD_OVERRUN` (visible, no refund). Coupons do not apply to events.

### Pricing rules
Price is integer COP: 0 (free) or ≥ 1,500 (Wompi minimum); the early-bird price must also be ≥ 1,500. Price, early-bird and `requiresApproval` are locked once any registration exists. On an approval event the price is only informative (the amount to transfer).

### Admin (`/home/admin/eventos`)
Create/edit (Draft freely editable and deletable), cover upload, course (optional), tutors (≥ 1 approved), modality (Virtual with a pasted `https` link — Zoom/Meet, the form default — or an auto Meet on the central calendar; In-person with a location), payment method — **Wompi** (default: paid online at registration through the same checkout as a tutoring session, confirmed on its own, Calico absorbs the fee) or **manual** (`requiresApproval`: transfer, each registration approved by an admin) — shown as a chip in the list and the detail, listed/hidden. Publish validates and creates the Meet when asked. Published events can only be cancelled. Detail tabs: registrations (+ CSV; on approval events a summary and approve / reject per row), payments (totals, pending refunds and anomalies, "mark refunded"; hidden on approval events), material (upload, choose from Posts or add a link / open / delete, Published events), survey results (each review can be deleted: it leaves the tutor's public profile and rating, while the student keeps the material and cannot answer again), tutor payouts (manual, traceability only). The detail also shows the poster URL `/repasos?ref=afiche` and, on a free event that ended, the attendance link. A free repaso owes its tutors nothing by default, whatever its headcount. If the team does pay them, the form takes a "payment per tutor" (`tutorMinPayout`, the total for the whole repaso): each tutor is owed that amount, Calico pays it out of pocket, and the repaso shows as a loss (negative Calico net) in Métricas, Dinero and the tutor payouts. **Suggested amounts** (repasos created since Dec 2026): the form suggests the minimum per tutor (1.5 × the recommended price of the course level × hours) and the price per student with which 11 registrants cover the tutors and Calico's 30,000, and shows how both end up with the price typed. **Minimum of 11**: a paid repaso whose tutors charge needs 11 confirmed students. The list shows "8 of 11"; from 48 hours before, the detail offers to wait or cancel (with the reason already written) and every admin gets a daily notification. It is never cancelled on its own: if nobody cancels it, it is held and each tutor gets their minimum. Actions: remind event (1 h cooldown), remind survey (24 h per registrant), cancel event. A finished repaso can no longer be edited, but its detail offers **Pago a tutores**: the minimum per tutor (or the payment per tutor of a free repaso) and "the tutors don't charge" can be corrected there when what was agreed with the tutors differs from the default rule; earnings and what the tutors are owed are recalculated from it. Every mutation is audit-logged.

### Tutor
Their events are in "Mis sesiones" (§2.4), with the meeting link and the confirmed count. Statistics (`/tutor/statistics`) has a Reviews section with every review the tutor received, from tutoring sessions and repasos alike, unaffected by the page's filters. The "new review" notification opens it.

### Anomalies
Duplicate payments, payments for a cancelled event or a cancelled registration are queued as `Pending` refunds; refunds are manual and then marked refunded in admin.

---

## 6. Business Rules Summary

| Rule | Detail |
|---|---|
| Email verification gate | No JWT issued before email verified; login returns 403 if not verified |
| Tutor approval granularity | Per-subject — a tutor can be approved for some courses and not others |
| Tutor visibility | Students only see tutors with a profile photo (since 2026-12-22) and ≥ 3 free hours (`MIN_LISTING_HOURS`) in the next 7 days; the same rule drives course "tutores disponibles" counters and the "Avísame" flow. Hidden tutors get a dot on "Inicio" and a line there that says why |
| Tutor follow-up | 5 rejections, or 3 between cancellations and no-shows, in a semester → the team talks with the tutor first; never automatic (Personas → Seguimiento). Only cancellations charged to the tutor count |
| No-shows | Wait 15 min, report within 48 h of the end, an admin decides. Student: no refund, half and half after Wompi. Tutor: refund or free reschedule, and 30 % commission on their next session only (§2.2.3) |
| Schedule reminder | Admins can email hidden tutors (Brevo template 16 + in-app notification); bulk sends skip anyone reminded in the last 3 days, single sends don't; every send is audited as `TUTOR_AVAILABILITY_REMINDER` |
| Pricing authority | Calico sets the recommended price of each course; each tutor may charge from 10 % below to 25 % above it (§2.2) |
| Server-authoritative amount | Client-submitted `amount` is always ignored on payment creation |
| Group sessions | Up to 6 people counting who books (tutor can lower it); +10 % of the price per hour per extra person per hour, half to the tutor and half to Calico (+10 000 COP split 85/15 before 2027-1); one student pays every seat and invites the rest by email; guests join free, can leave but not cancel; coupons never discount the surcharge |
| Coupons are server-side only | The client sends a code; discount, final amount and tutor payout base are computed, reserved and signed on the server, then reconciled against the stored intent snapshot on confirmation |
| Minimum charge | A coupon never drops the charge below 1 500 COP (Wompi minimum), except a 100 % courtesy coupon, which makes the booking free and skips Wompi entirely (always absorbed by Calico) |
| Who absorbs a discount | `CALICO` coupons keep the tutor at 80 % of the list price; `SHARED` coupons pay the tutor 80 % of the discounted amount |
| Payment status | Wompi payments are `paid` from creation (transaction verified APPROVED with the private key); `pending` only for manual sessions awaiting payment, until an admin uploads the payment proof |
| Cancellation window | Student: until the start (≥ 1 h: 95 % back; < 1 h: 45 % back and 40 % for the tutor). Tutor: up to 6 hours before, full refund |
| Auto-calendar on accept | Google Calendar event + Meet link created on session accept, deleted on cancel |
| Wompi webhook integrity | HMAC against `WOMPI_INTEGRITY_SECRET` verified before any state mutation |
| Admin role freshness | Admin role is read from DB on every request — not from JWT |
| Audit log immutability | Admin actions are insert-only in `admin_audit_log` |
| Identity source | Always `auth.sub` from verified JWT — never from request body/URL |
| Event refund window | 6 h (`EVENT_CANCEL_REFUND_HOURS`), its own rule, not the tutoring one; a payment is refundable only if the registration is cancelled ≥ 6 h before `startsAt`; admin cancellation refunds all |
| Event hold | A paid checkout reserves a seat/early-bird slot for 30 minutes (`EVENT_HOLD_MINUTES`) |
| Event ratings | Survey ratings create `Review` rows and count toward the tutor's public rating |
