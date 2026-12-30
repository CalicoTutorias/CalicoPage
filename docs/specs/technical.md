# Calico — Technical Specification

Full reference for the database schema, API routes, environment variables, and external services. For conventions and patterns see [../PATTERNS.md](../PATTERNS.md).

---

## Database Schema (PostgreSQL + Prisma)

Schema source: `prisma/schema.prisma`. Generated client: `src/generated/prisma/`.

### Tables

| Table | PK type | Description |
|---|---|---|
| `users` | UUID | Core user — auth, profile, role |
| `tutor_profiles` | UUID (userId) | Tutor-specific data (1:1 with user) |
| `tutor_applications` | UUID | Application to become a tutor. `grades_s3_key` (private file) and `monitoring_experience`; both NULL before 2026-12-22 |
| `tutor_courses` | composite (tutorId, courseId) | Many-to-many tutor ↔ course with per-course status and the tutor's own price: `price_per_hour` (`NUMERIC(10,2)`, null = the course's `base_price`, the recommended price). Read it through `tutorPricePerHour` (`src/shared/payments/tutor-price.js`), which keeps it within −10 % / +25 % |
| `departments` | UUID | Academic departments |
| `careers` | UUID | Academic careers (FK to department) |
| `courses` | UUID | Academic courses with complexity + base price; `career_id` FK to `careers` (`NOT NULL`, indexed) |
| `topics` | UUID | Course subtopics |
| `course_prices` | UUID | Admin-set override prices per course |
| `schedules` | UUID | Tutor schedule preferences (1:1 with user). `accepts_packages` (default `true`): whether they agree with the discount of the hours packages; no row = agrees (`package-math.js` `acceptsPackages`) |
| `availabilities` | UUID | Weekly recurring time blocks per tutor |
| `sessions` | UUID | Tutoring session (Individual or Group). `cancellation_rule` (`Full`/`Early`/`Late`, null if not canceled or canceled before 2027-1) says how its money was split. The tutor's answer to a paid session: `confirmation_requested_at`, `tutor_response_deadline` (null = never expires), `tutor_response` (`Confirmed`/`Declined`/`NoResponse`), `tutor_responded_at`, `tutor_response_channel` (`Email`/`App`), `tutor_response_reason`. `rebooked_from_id` (unique, self FK): the session this one replaces. When nobody answered: `timeout_outcome` (`Alternatives`/`NoAlternatives`), `timeout_notified_at`, `rebook_deadline_at` (until when the same time was offered) and `reminder_20m_sent_at`; both marks are claimed before sending, so no notice is repeated |
| `session_participants` | composite (sessionId, studentId) | Students enrolled in a session. Read oldest first: `participants[0]` is whoever booked (the organiser of a group session) |
| `session_invitations` | UUID | Invitation to a group session: `email`, `token_hash` (SHA-256 of the single-use token of the emailed link; the token is never stored), `status` (`Pending`/`Accepted`/`Declined`/`Revoked`), `invited_by_id`, `accepted_by_id`, `sent_count`, `last_sent_at`. Unique `(session_id, email)` |
| `session_reschedule_requests` | UUID | Proposal to move a session by agreement: `requested_by_id`, `respondent_id` (who must answer), `from_start`/`from_end` (the session's time when proposed — the request only counts while the session is still there), `to_start`/`to_end`, `message`, `status` (`Pending`/`Accepted`/`Declined`/`Withdrawn`/`Expired`), `responded_at`. Indexes `(session_id, status)`, `(respondent_id, status)` |
| `session_no_shows` | UUID | "No llegó" reports (plan F7-A): `session_id`, `session_start` (the time reported; unique with `session_id`), `tutor_id`, `absent_party` (`Tutor`/`Student`), `status` (`Reported`/`Confirmed`/`Dismissed`), `resolution` (`Refund`/`Reschedule`/`Split`), `note`, `reported_by_id`, `decided_at`, `decided_by_id`, `decision_note`. Penalty of an absent tutor, only with `resolution = Refund`: `penalty_payment_id` (unique: the payment that carried it; null = pending) and `penalty_amount` (what it took from the tutor) |
| `session_chat_messages` | UUID | Chat of a session: `sender_id`, `body` (≤ 500), `flags` (`text[]`: `phone`/`whatsapp`/`email`/`social`/`link`/`contact`/`payment`, from `src/shared/sessions/chat-contact-detector.js`; empty = no alert), `reviewed_at`, `reviewed_by_id`. Index `(session_id, created_at)`. Deleted by the daily cron 30 days after the session ends, unless the chat has an unreviewed alert or the session an undecided no-show |
| `session_chat_members` | (session_id, user_id) | Who has the chat open (`last_seen_at`, written at most every 8 s; null once they leave) and when they were last told by email (`last_notified_at`) |
| `session_attachments` | UUID | Files attached to a session |
| `session_materials` | UUID | Study material of a session, left by the tutor or an admin; the student downloads it after a review with a comment |
| `material_ratings` | UUID | A student's 1–5 stars for **all** the study material of a session **or** of a repaso (not per file): `student_id`, `session_id` XOR `event_id`, `rating`. One per student and session (`UNIQUE (session_id, student_id)`) or event (`UNIQUE (event_id, student_id)`); rating again updates it. CHECKs `material_ratings_session_xor_event` and `material_ratings_rating_range` (migration `20261222000000`, also in `prisma/sql/material_ratings_checks.sql`, which the integration suite applies after `db push`). Cascades with the user, session and event |
| `payments` | UUID | Payment record per session. Money breakdown: `amount` (charged by Wompi), `original_amount` (list price), `discount_amount`, `tutor_payout_base` (base of the tutor's share), `tutor_payout_amount` (what the tutor is owed, NOT NULL: fixed when the payment is written with the rule of that moment — since 2027-1, 80 % of the base without the surcharge + half of `group_surcharge`; 85 % of the whole base before — so a commission change never rewrites old payments; migrations 20261221000000 + 20261222120000), optional `coupon_id`. `group_surcharge` = part of `original_amount` that comes from the extra people of a group session (0 for individual ones). `wompi_id` is unique |
| `coupons` | UUID | Discount coupons (code, `PERCENT`/`FIXED` value, who absorbs the discount, limits, validity, soft-delete). Admin-managed |
| `session_packages` | UUID | Hours packages of manual sessions: one student, one tutor, one course, `committed_minutes`, and a snapshot of the tier (`discount_percent`, `tutor_share_percent`) from `src/shared/payments/package-math.js`. `ACTIVE` → `CLOSED` (records `used_minutes` and `settlement_amount`). `payments.package_id` links each session of the package; a payment has a coupon OR a package. **Prepaid** (`paid_at` not null, `prepaid-package.js`): bought on the page with one Wompi charge (`wompi_id`, `intent_reference`, both unique), with its frozen `price_per_hour`, `amount` and `expires_at`; the manual-package screens leave it out |
| `coupon_redemptions` | UUID | One row per payment intent that used a coupon: `RESERVED` hold at intent time → `APPROVED` on payment (linked to the payment + session) or `RELEASED` on failure. Stores the pricing snapshot |
| `reviews` | UUID | Rating per session **or** per event (exclusive arc: `session_id` XOR `event_id`, enforced by CHECK `reviews_session_xor_event` in `prisma/sql/`). `submitted_at`: when the student rated, set once (a session's row is an empty placeholder before that, so it is not a creation date; editing a review does not move it). `session_id` and `course_id` are nullable; `event_session_index` is the day of a multi-day repaso being reviewed (0 otherwise); `UNIQUE (event_id, event_session_index, student_id, tutor_id)`: one review per tutor per day |
| `events` | UUID | Group event ("repaso"): slug (unique, immutable once published), COP price (0 = free), early-bird slots/percent, modality, `auto_meet`/`meeting_url`/`location`, `is_listed`, `requires_approval` (registrations wait for an admin; price only informative), `attendance_code` (private post-event attendance link of a free event; null = closed), `earnings_rule` (`LEGACY` / `MIN_OR_SHARE` / `LEVEL_BASED`; `createEvent` writes the last one), status Draft/Published/Canceled. "Finished" is derived from `ends_at < now` |
| `event_tutors` | composite (eventId, tutorId) | Tutors of an event, `position` = display order |
| `event_registrations` | UUID | One row per (event, user): `PendingPayment` (30-min hold, `reserved_at`) / `PendingApproval` (approval events) / `Confirmed` / `Rejected` / `Canceled`; frozen amounts; `intent_reference` (unique); `source` (?ref=); refund method/details; `survey_reminded_at`; `reviewed_at`/`reviewed_by_id` (approve/reject) |
| `event_payments` | UUID | Each approved Wompi transaction for an event. `wompi_id` unique = idempotency barrier; `flag` marks anomalies; `refund_status` None/Pending/Refunded |
| `event_survey_responses` | UUID | Post-event survey, one per registration and `session_index` (`UNIQUE (registration_id, session_index)`: a multi-day repaso has one per day, from 0; any other event only 0) (`attended`, `event_rating`, `heard_from` + `heard_from_detail` for "other", `would_recommend`; the closed values live in `src/shared/events/survey-questions.js`, plain strings, null on older responses) |
| `event_tutor_payouts` | UUID | Manual payouts to tutors made outside the platform (traceability only) |
| `event_materials` | UUID | Study material of an event, a file or an external link (a CHECK requires exactly one of `s3_key` and `url`). `s3_key` (unique per event; private `event-materials/` prefix for uploads), `post_slug` (set when the file is a post's own object in the posts bucket: referenced, not copied), `url` (`https` link, unique per event; `mime_type` and `file_size` are null and `file_name` is the name the admin typed), file name, MIME type, size, uploader. Available only to `Confirmed` registrants with a survey response |
| `notifications` | UUID | In-app notifications |
| `news_posts` | UUID | Admin-authored news/announcements (Markdown content, optional S3 image) shown on the public `/noticias` page and, as a compact carousel, on the student/tutor homes. Deliberately **not** on the landing — see "News surfaces" below |
| `semester_restarts` | UUID | Each semester restart, with a JSON copy of the deleted schedules. The latest one sets since when `tutor_onboarding_checks` count |
| `tutor_onboarding_checks` | (`user_id`, `item`) | Videos watched and rules read by each tutor, with the date |
| `admin_audit_log` | UUID | Immutable log of all admin mutations |
| `integration_keys` | UUID | Keys other applications use on `/api/integrations/v1`: `name`, `key_hash` (SHA-256, the key is never stored), `hint` (last 4 characters), `scopes`, `last_used_at`, `revoked_at` |
| `integration_request_logs` | UUID | Every request made with a valid key: path, query, status, IP. Deleted after 90 days by the daily cron |

### Enums

```
Role:                       STUDENT | ADMIN
AuthProviderEnum:           Local | Google
ComplexityEnum:             Introductory | Foundational | Challenging
SessionTypeEnum:            Individual | Group
SessionStatusEnum:          Pending | Accepted | Rejected | Completed | Canceled
CancellationRuleEnum:       Full | Early | Late
SessionTutorResponseEnum:   Confirmed | Declined
SessionTutorResponseChannelEnum: Email | App
LocationTypeEnum:           Virtual | Custom
TutorApplicationStatusEnum: Pending | Approved | Rejected
TutorCourseStatusEnum:      Pending | Approved | Rejected
PaymentStatusEnum:          pending | paid | failed
TutorPayoutStatusEnum:      pending | paid
ReviewStatusEnum:           pending | done
CouponDiscountTypeEnum:     PERCENT | FIXED
CouponAbsorberEnum:         CALICO | SHARED | SPLIT
CouponRedemptionStatusEnum: RESERVED | APPROVED | RELEASED
EventStatusEnum:            Draft | Published | Canceled
EventModalityEnum:          Virtual | InPerson
EventRegistrationStatusEnum: PendingPayment | Confirmed | Canceled
EventPaymentFlagEnum:       DUPLICATE | EVENT_CANCELED | REGISTRATION_CANCELED | EARLY_BIRD_OVERRUN
EventRefundStatusEnum:      None | Pending | Refunded
PaymentIntentKindEnum:      session | event | package
```

> Majors/careers are **not** an enum. They are the `Department` + `Career` tables (UUID PKs). `User.careerId` is a UUID FK. The legacy `MajorEnum` was removed in the Firebase → PostgreSQL migration. `Course.careerId` is also a UUID FK to `Career` (every course belongs to exactly one career, matched from its `code` prefix — see migration `20260621000000_add_course_career_relation`).
>
> **Courses with the same name** ("Estática" in Civil and in Mecánica): screens where a course is chosen show career and code under the name (`courseDetail`, `src/shared/courses/course-detail.js`). Emails, notifications and small windows add the career only when the name is repeated: session, package, invitation, reschedule, chat and review repositories return `course.name` already labelled (`withCourseLabels`, `src/lib/repositories/course-label.js`, cached 5 min), and `/api/courses` adds `label` next to the plain `name`. A new query whose course name reaches people goes through it, outside any transaction.

### Key Fields

| Field | Table | Description |
|---|---|---|
| `role` | `users` | `STUDENT` or `ADMIN`. Read fresh from DB by `requireAdminUser` on every request — never trusted from JWT |
| `isTutorRequested` | `users` | User submitted a tutor application |
| `isTutorApproved` | `users` | User has at least one approved tutor subject |
| `isEmailVerified` | `users` | Hard login gate — JWT not issued until `true` |
| `verified_university` | `users` | Code of the university whose email the user verified (`'uniandes'`, from `src/shared/universities/universities.js`). The **only** public trace of it: the "Uniandes verificado" badge (tutor cards/profile, session participants, reviews, event tutors/comments) |
| `university_email` / `university_email_verified_at` | `users` | The verified university email (unique), independent of the login email (a Gmail login can verify an `@uniandes.edu.co` address). Private: stripped from generic reads (`PRIVATE_FIELDS`); the owner reads it through `GET /api/users/me/university-email`. A verified `@uniandes.edu.co` login email (registration link or Google) earns it automatically (`grantFromVerifiedLoginEmail`) |
| `pending_university_email` / `university_email_token` / `university_email_token_expiry` / `university_email_sent_at` | `users` | Verification in progress: requested email, SHA-256 of the 32-byte link token (24 h, single use), and when the last email went out (60 s cooldown, DB-backed) |
| `whatsapp_tag` | `users` | WhatsApp username without the `@`, typed by an admin on a manual session. Internal contact data: not unique, stripped from generic user reads (`PRIVATE_FIELDS`), read only through the admin selects `findContactByEmail` and `MANUAL_SESSION_SELECT` |
| `isActive` | `users` | `false` = suspended. Checked by `requireAdminUser` |
| `lastSeenAt` | `users` | Last time user was in the app. Updated on login + `/api/auth/me` heartbeat (throttled 30 min). Powers admin "active users" metric |
| `suspendedAt` / `suspendedReason` | `users` | Set when admin suspends a tutor |
| `autoAcceptSession` | `schedules` | No effect: every paid session waits for its tutor (functional §2.2.5) |
| `bufferTime` | `schedules` | Minutes between sessions (default 15) |
| `dayOfWeek` | `availabilities` | 0 (Sunday) to 6 (Saturday) |
| `maxCapacity` | `sessions` | 1 for Individual, 2–20 for Group |
| `cancellationReason` | `sessions` | e.g. `TUTOR_SUSPENDED` for bulk cancellations |
| `status` | `tutor_courses` | `Pending / Approved / Rejected / Paused` per subject. Only `Approved` is offered to students (search, profile, booking). `Paused`: approved, but the tutor stopped offering it; only `Approved` ↔ `Paused` is in the tutor's hands |
| `original_amount` / `discount_amount` / `tutor_payout_base` | `payments` | `amount = original_amount − discount_amount`. `tutor_payout_base` = `original_amount` when Calico absorbs the coupon (or no coupon), `amount` when the discount is shared with the tutor. Every payout/metric applies `fees.js` to these, never the rate inline. What the tutor is owed is read back from `tutor_payout_amount` (`fees.js` `tutorOwedFor` / `tutorOwedFromTotals`), written by `payment.repository` `buildPaymentData` with `tutorPayoutAmount(base, { groupSurcharge })`; `recordExternalCharge` keeps the stored share unless the base changes (a shared 100 % coupon), then fixes it again with today's rule |
| `status` | `payments` | Wompi payments are created **`paid`** (transaction verified APPROVED via the private key). `pending` only for manual sessions awaiting payment |
| `proof_s3_key` / `proof_uploaded_at` | `payments` | Screenshot of the student's payment on a manual session (private S3 object). Registering it is the only way a manual payment becomes `paid`. Admin-only: `findById`, `findByStudentId` and `findByTutorId` omit it because `/api/payments/*` reads reach students and tutors |
| `absorber` | `coupons` | `CALICO`: tutor keeps 80 % of the list price, discount comes out of Calico's commission. `SHARED`: tutor takes 80 % of the discounted amount (85 % for payments before 2027-1, as stored). `SPLIT`: tutor takes 80 % of the list price minus half the discount (first-session coupon) |
| `status` | `coupon_redemptions` | `RESERVED` counts against limits for 30 min (`COUPON_HOLD_MINUTES`), then expires on its own; `APPROVED` is a consumed use; `RELEASED` = payment failed / hold superseded. Approving anything but a fresh `RESERVED` hold re-validates the limits under the coupon row lock (`payment.repository.createWithCouponRedemption` + `coupon.service.prepareRedemptionApproval`); over-limit payments are refused with `COUPON_LIMIT_EXCEEDED` |
| `deleted_at` | `coupons` | Soft delete when the coupon has redemptions (history kept); hard delete only when never used |

### Sensitive Fields (never expose in API responses)

`passwordHash`, `verificationToken`, `resetToken`, `otpCode`, `studentRating`, `universityEmailToken`, and the university email itself (only `verifiedUniversity` is public)

All repositories sanitize these. The `select` in admin user queries uses an explicit allow-list.

---

## API Routes

All protected routes require `Authorization: Bearer <token>`.

### Auth (`/api/auth/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/auth/register` | POST | — | Create account + send verification email. No JWT issued. On an address still unverified, the new data replaces the old: the last link sent activates the last password. The name cannot contain links |
| `/api/auth/login` | POST | — | Email + password → JWT. Rejects if `!isEmailVerified` |
| `/api/auth/me` | GET | ✓ | Validate token, return user profile. Refreshes `lastSeenAt` (throttled 30 min) |
| `/api/auth/verify-email` | POST | — | Validate token → mark verified (requires explicit user click) |
| `/api/auth/verify-email` | GET | — | No-op redirect to `/auth/confirm-email?token=` (scanner-safe; legacy email links) |
| `/api/auth/resend-verification` | POST | — | Resend verification email |
| `/api/auth/verify-university-email` | POST | — | `{ token }` from the university-email link (page `/auth/confirmar-universidad`, explicit click). `success` 200 · `invalid`/`expired`/`unsupported` 400 · `taken` 409. No session needed |
| `/api/auth/forgot-password` | POST | — | Send password reset link via Brevo |
| `/api/auth/reset-password` | POST | — | Validate reset token → set new password |
| `/api/auth/check-verification` | GET | — | Check if email is verified |
| `/api/auth/change-password` | POST | ✓ | Change password. 5 attempts / 15 min per user. Closes the other sessions and renews this one's cookie. `409 PASSWORD_NOT_SET` for Google accounts |
| `/api/auth/logout` | POST | — | Clears the cookie and revokes the user's tokens on every device |
| `/api/auth/google` | POST | — | Verify Google ID token → create/link user → JWT. Linking an account whose email was never verified drops its password |

### Sessions (`/api/sessions/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/sessions` | POST | ✓ | Create session (student books tutor) |
| `/api/sessions` | GET | ✓ | My sessions (tutor or student view) |
| `/api/sessions/stats` | GET | ✓ | Aggregated session stats |
| `/api/sessions/[id]` | GET | ✓ | Session details + reviews |
| `/api/sessions/[id]/accept` | PUT | ✓ tutor | Confirm a `Pending` session (`tutor-confirmation.service`): calendar event, emails, notifications. `{ session, changed }`; the same answer again → 200 with `changed: false`. `409 ALREADY_ANSWERED \| SESSION_STARTED` |
| `/api/sessions/[id]/reject` | PUT | ✓ tutor | Decline it. Body `{ reason? }` (≤ 300). The charge stays, with its refund pending; hours of a package return. Same answers as `accept` |
| `/api/session-responses/[token]` | GET | signed link | What the tutor's email opens: `{ view }` with `state` (`pending`/`confirmed`/`declined`/`canceled`/`expired`/`reassigned`) and the session. Never writes |
| `/api/session-responses/[token]` | POST | signed link | `{ answer: 'confirm'\|'decline', reason? }` → `{ view, changed }`. The token (JWT, purpose `session_response`, signed with `JWT_SECRET`) names one session and one tutor and expires with the time to answer; the state is checked again on every call |
| `/api/sessions/[id]/rebook` | GET | ✓ organiser | How to book again a session declined or not answered: tutors at the same time (`sameTimeUntil`: until when, if it was not answered), other hours its payment covers, refund |
| `/api/sessions/[id]/rebook` | POST | ✓ organiser | `{ tutorId, startTimestamp }` → 201 `{ session }` (`Pending`). Moves the payment, guests, invitations and files in one transaction. `409 REBOOK_NOT_AVAILABLE` (with `rebookedToId`) `\| TUTOR_NOT_ELIGIBLE \| NOTICE_TOO_SHORT` or a booking refusal |
| `/api/sessions/[id]/complete` | PUT | ✓ tutor | Mark completed (enables reviews) |
| `/api/sessions/[id]/cancel` | PUT | ✓ | Cancel (`session-cancellation.service`; rules in `src/shared/sessions/cancellation.js`). Body `{ reason, refundMethod?, refundMethodDetails?, expectedRefund? }`. The time limit is enforced here: student until the start, tutor ≥ 6 h (`400 CANCELLATION_DEADLINE_PASSED`). In one guarded transaction it stores `sessions.cancellation_rule` and, on each charged payment, `refund_status = Pending` + `refund_amount` (the exact amount due); `Late` also sets `tutor_payout_amount` to the tutor's 40 %. If `expectedRefund` (what the dialog promised) is no longer right, nothing is written: `409 { code: REFUND_CHANGED, refund }`. Then the Calendar event is marked canceled and both sides are notified. On a session the tutor or Calico canceled, the same call stores the student's refund method. Among the students only the one who booked (paid) can cancel or choose the refund; a guest of a group session gets `403 { code: GUEST_CANNOT_CANCEL }` |
| `/api/sessions/[id]/leave` | POST | ✓ | A guest leaves a group session before it starts: seat freed, removed from the calendar event, no refund. The student who booked gets `409 ORGANIZER_CANNOT_LEAVE` |
| `/api/sessions/[id]/invitations` | GET | ✓ member | Seats (`total`, `taken`, `pending`, `free`) of a group session. The invited addresses only for the student who booked |
| `/api/sessions/[id]/invitations` | POST | ✓ organiser | `{ email }` — invite into a free paid seat. Rate-limited 10 / 10 min per user. `409 NO_SEATS_LEFT \| ALREADY_INVITED \| INVITATION_LIMIT`, `400 INVITE_*` |
| `/api/sessions/[id]/invitations/[invitationId]` | DELETE | ✓ organiser | Withdraw a pending invitation (its link dies, the seat is free) |
| `/api/sessions/[id]/invitations/[invitationId]/resend` | POST | ✓ organiser | Re-send with a **new** token. `429 RESEND_TOO_SOON \| RESEND_LIMIT` (3 sends, 5 min apart) |
| `/api/sessions/[id]/reschedule-requests` | GET | ✓ member | `{ role, request, canPropose }`: the open proposal to move the session, if any (`mine`, `canRespond`, times, `requestedBy`; the `message` only for the tutor and the student who booked) |
| `/api/sessions/[id]/reschedule-requests` | POST | ✓ tutor / organiser | `{ startTimestamp, message? }` — propose a new start (same duration). Rate-limited 10 / 10 min per user. Emails and notifies the other side. `400 INVALID_TIME \| START_IN_PAST \| SAME_TIME \| TOO_FAR_AHEAD \| MESSAGE_TOO_LONG`, `403 GUEST_CANNOT_RESCHEDULE`, `409 SESSION_NOT_ACTIVE \| SESSION_STARTED \| SESSION_CHANGED \| SESSION_CONFLICT \| TUTOR_ALREADY_PAID \| REQUEST_PENDING`, `429 REQUEST_LIMIT` |
| `/api/sessions/[id]/reschedule-requests/[requestId]` | DELETE | ✓ proposer | Withdraw an unanswered proposal. `409 REQUEST_NOT_PENDING` |
| `/api/sessions/[id]/reschedule-requests/[requestId]/accept` | POST | ✓ respondent | Move the session to the proposed time. Decided in a `Serializable` transaction under `SELECT … FOR UPDATE` on the session row (answered once; never onto another session of the tutor; retried on serialization failure). Then the Calendar event is patched (`sendUpdates: 'all'`), never undoing the move. Answers `{ session: { id, startTimestamp, endTimestamp }, calendar: updated\|failed\|none }`. `409 REQUEST_NOT_PENDING \| REQUEST_EXPIRED \| SESSION_NOT_ACTIVE \| SESSION_STARTED \| SESSION_CHANGED \| SESSION_CONFLICT \| TUTOR_ALREADY_PAID \| TRY_AGAIN` (the ones that can never succeed close the request as `Expired`; `SESSION_CONFLICT` leaves it pending) |
| `/api/sessions/[id]/reschedule-requests/[requestId]/decline` | POST | ✓ respondent | Decline; the session stays. Emails and notifies whoever proposed |
| `/api/sessions/[id]/no-show` | GET | ✓ member | `{ role, report, canReport, opensAt }`: the "No llegó" report of the session at its current time (never the notes) and whether the caller can make one; `opensAt` only while the 15 minutes run |
| `/api/sessions/[id]/no-show` | POST | ✓ tutor / organiser | `{ note? }` (≤ 500) — report that the other side did not come; who is missing comes from the caller. Rate-limited 10 / 10 min per user. `403 GUEST_CANNOT_REPORT`, `409 TOO_EARLY \| WINDOW_CLOSED \| SESSION_NOT_REPORTABLE \| SESSION_REVIEWED \| TUTOR_ALREADY_PAID \| ALREADY_REPORTED`, `400 NOTE_TOO_LONG` |
| `/api/sessions/[id]/chat` | GET | ✓ member | `{ open, closesAt, messages: [{ id, body, createdAt, mine, senderName }] }`, newest 200. Polled every 4 s (15 s far from the session), which marks the caller as reading. Closed (not `Accepted`/`Completed`, 48 h after the end, or nobody registered on the other side): `{ open: false, messages: [] }`. Rules in `src/shared/sessions/session-chat.js` |
| `/api/sessions/[id]/chat` | POST | ✓ member | `{ body }` (≤ 500) — send a message; the sender comes from the JWT. Rate-limited 20 / min per user. Everyone else who is not reading (25 s) gets an email (`src/lib/emails/session-chat.js`, no Brevo template) and an in-app `session_chat_message`, at most one per person, session and 10 min. A flagged message is delivered, its text is left out of the email, and the active admins get `session_chat_alert` (once until reviewed). `400 EMPTY_MESSAGE \| MESSAGE_TOO_LONG`, `403 FORBIDDEN`, `409 CHAT_CLOSED` |
| `/api/sessions/[id]/chat/presence` | DELETE | ✓ | The caller left the page: from now on they are told by email |
| `/api/reschedule-requests` | GET | ✓ | Proposals waiting for my answer (as tutor or as the student who booked), sessions still to come |
| `/api/sessions/[id]/reviews` | POST | ✓ | Create/update review |

Student payloads of a group session (`GET /api/sessions`, `GET /api/sessions/[id]`, accept) go through `session.service.scopeSessionForStudent`: `isOrganizer` + `organizerId`, the other students reduced to name/photo (no email), `payments` only for the organiser, `reviews` only their own. **Emails:** neither side of a session gets the other's email, individual or group: `hideOtherEmails` (`src/lib/services/session-privacy.js`) removes every email but the caller's own from all tutor and student responses, also accept / reject / complete / cancel and `GET /api/payments/[id]`. Only admins receive them; the server keeps reading them for emails and Calendar.

### Group invitations (`/api/session-invitations/`)

`key` = the secret token of the invitation email, **or** the invitation id for the account it was addressed to (login email or verified university email; the in-app notification links there). Any other account gets 404 for an id.

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/session-invitations` | GET | ✓ | My pending invitations (sessions still to come) |
| `/api/session-invitations/[key]` | GET | optional (required for an id) | Preview: `state` (`open`/`accepted`/`closed`/`expired`/`full`), inviter first name, course, tutor name, time, seats, `viewer`. No emails, price or Meet link. Rate-limited 30/min per IP |
| `/api/session-invitations/[key]/accept` | POST | ✓ | Join as `auth.sub`. Decided under `SELECT … FOR UPDATE` on the session row (one link = one guest; never above `maxCapacity`). Adds the guest to the calendar event, emails template 7, creates the pending review. Idempotent for the same user. `409 INVITATION_NOT_PENDING \| SESSION_NOT_ACTIVE \| SESSION_STARTED \| SESSION_FULL \| ALREADY_JOINED \| SELF_BOOKING` |
| `/api/session-invitations/[key]/decline` | POST | optional (required for an id) | Decline; the seat is free again |

`POST /api/sessions/[id]/join` (anyone logged in could join a `Group` session without paying) was removed with this feature.

### Session Material

From the tutor or an admin to the student, the opposite direction of the attachments below. Auth: `authenticateRequest`, 30 calls/min; the user is always `auth.sub` and the admin role is read from the database. Business codes travel as `error`; the map is in `src/app/api/sessions/[id]/materials/_shared.js`.

| Route | Method | Description |
|---|---|---|
| `/api/sessions/[id]/materials` | GET | `{ canManage, canUpload, locked, lockReason, count, materials }`. Tutor and admins get the list with `uploadedByTutor` and `canDelete`, plus `rating: { average, count }` (the students' stars, one decimal, `average` null with none). The student gets the list only after a review with a comment, plus `myRating` (their stars or null); before that `count` and `lockReason` (`REVIEW_REQUIRED` / `COMMENT_REQUIRED`) and no names. Anyone else: 403. Never the S3 key |
| `/api/sessions/[id]/materials/rating` | PUT | Body `{ rating: 1–5 }` → `{ rating }`. A student of the session rates **all** its material; rating again changes it. Same lock as the downloads (`MATERIALS_LOCKED` 403); tutor, admin or anyone else `FORBIDDEN` 403; no material `NO_MATERIALS` 409; bad body 422 |
| `/api/sessions/[id]/materials/presigned-url` | POST | Tutor or admin. Body `{ fileName, fileSize }`, same file rules as the material of a repaso (`src/shared/events/event-materials.js`, 100 MB), at most 20 per session. Refuses canceled and rejected sessions (`SESSION_NOT_ELIGIBLE`). The browser sends the returned `contentType` and `x-amz-tagging: status=unconfirmed` |
| `/api/sessions/[id]/materials` | POST | Tutor or admin. Body `{ s3Key, fileName }`. Checks the key belongs to this session and the object exists, stores the row and confirms the tag |
| `/api/sessions/[id]/materials/[materialId]` | DELETE | A tutor only removes their own files; an admin, any. Row first, then the S3 object (best-effort) |
| `/api/sessions/[id]/materials/[materialId]/download` | GET | `{ url, fileName }`: presigned GET, 5 min, attachment. Same lock as the list (`MATERIALS_LOCKED` 403) |

Admin uploads and deletes are audited (`SESSION_MATERIAL_UPLOAD`, `SESSION_MATERIAL_DELETE`). `GET /api/sessions` for a student and the manual-session rows carry `materialsCount`.

### Session Attachments

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/attachments/presigned-urls` | POST | ✓ | Batch presigned PUT URLs (subject-scoped). Used at **booking time** |
| `/api/sessions/[id]/attachments/upload-urls` | POST | ✓ | Session-scoped presigned PUT URLs. Used to add files **from history** |
| `/api/sessions/[id]/attachments/register` | POST | ✓ | Persist DB rows for uploaded files |
| `/api/sessions/[id]/attachments` | GET | ✓ | Presigned download URLs (access enforced: student creator or assigned tutor on Pending/Accepted) |

Max 5 files per session, ≤10 MB each, types: PDF/PNG/JPG/DOC/DOCX.

### Availabilities (`/api/availabilities/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/availabilities` | POST | ✓ tutor | Create a block (`dayOfWeek`, or `recurring: false` + `specificDate`), or the same weekly block on several days (`daysOfWeek`): days with a manual block crossing those hours are left alone and returned in `skippedDays`; 409 `OVERLAP` if none is free |
| `/api/availabilities` | GET | — | List all blocks |
| `/api/availabilities/[id]` | GET/PUT/DELETE | ✓ | Single block CRUD |
| `/api/availabilities/me` | GET | ✓ | My availability blocks |
| `/api/availabilities/bulk-replace` | POST | ✓ tutor | Replace all blocks atomically |
| `/api/availabilities/sync-from-calendar` | POST | ✓ tutor | Pull availability from Google Calendar (mode `available`: events → blocks; mode `busy`: manual base − events → one-time blocks) |

**Published vs base blocks.** `availabilities.source` is `manual` or `calendar_sync`, and
`recurring=false` rows only apply on their `specificDate`. In sync mode `busy`
(`schedules.calendarSyncMode`) the manual rows are only the base of the subtraction and
are **not** published. `src/shared/availability/bookable-blocks.js` (`selectBookableBlocks`,
`blockAppliesToDate`) is the single source of truth for both rules; it is used by booking
validation (`session.service`), `GET /api/availabilities?userId`,
`GET /api/courses/[id]/availability` and the availability status service. The tutor's
own view (`/api/availabilities/me`) still returns every row so the base can be edited.

### Tutor (`/api/tutor/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/tutor/profile` | GET/PUT | ✓ tutor | Tutor profile CRUD |
| `/api/tutor/onboarding` | GET/POST | ✓ tutor | First steps on the tutor home: `{ onboarding: { steps: [{ id, done }], calendarNeedsReconnect, restartedAt } }`, ids `howToUse`, `principles`, `rules`, `courses`, `calendar`, `availability`, `photo`, `bio`, `payoutKey` (`calendar` is left out when the schedule was published by hand; `howToUse`, `principles` and `rules` until the first semester restart). `POST { item }` checks off `howToUse`, `principles` or `rules` (400 `INVALID_ITEM` for any other). Reads only our tables (never calls Google) |
| `/api/tutor/courses` | GET/POST | ✓ tutor | Manage courses offered. POST answers `422 VIDEO_REQUIRED` + `courseIds` when a `Challenging` course has no https link in `workSampleUrl`. GET `?withTutorCount=1` adds `course.availableTutorCount`: tutors students can see for that course, the same number as the course cards, the tutor included when listed |
| `/api/tutor/courses/[courseId]` | PUT/DELETE | ✓ tutor | Update/remove a course |
| `/api/tutor/courses/[courseId]/pause` | POST/DELETE | ✓ tutor | POST pauses an `Approved` course, DELETE resumes a `Paused` one (and evaluates Avísame). Repeating is harmless. `{ tutorCourse }`; not in the catalog → 404; any other status → 409 `INVALID_STATE`, so a tutor can never approve themselves |
| `/api/tutor/courses/[courseId]/price` | PUT | ✓ tutor | The tutor's own price per hour. Body `{ pricePerHour }`, whole COP, or `null` for the recommended price (sending exactly the recommended price also stores null). `{ tutorCourse }`; 400 `INVALID_INPUT`; not in the catalog → 404; not `Approved`/`Paused` → 409 `INVALID_STATE`; course without a price → 409 `NO_PRICE`; outside the range → 422 `PRICE_OUT_OF_RANGE` + `range: { recommended, min, max }` |

### Tutor Applications (`/api/tutor-applications/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/tutor-applications` | POST | ✓ | Submit application: motivation, subjects (`{ courseId, experience?, workSampleUrl? }`), `gradesS3Key`, `monitoringExperience?`, contact info, Bre-B key. `422` with `code` `GRADES_REQUIRED \| GRADES_INVALID_TYPE \| GRADES_TOO_LARGE \| COURSE_NOT_FOUND \| PHONE_IN_USE`, or `VIDEO_REQUIRED` + `courseIds` when a `Challenging` course has no https link. Rules: `src/shared/tutors/interview.js` |
| `/api/tutor-applications/grades/presigned-url` | POST | ✓, 10/hour | Presigned PUT for the grades, in the caller's own folder. Body `{ mimeType, fileSize }` |

### Notifications (`/api/notifications/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/notifications` | POST | ✓ | Create notification (internal) |
| `/api/notifications/[id]` | GET/DELETE | ✓ | Single notification |
| `/api/notifications/[id]/read` | PUT | ✓ | Mark as read |
| `/api/notifications/read-all` | PUT | ✓ | Mark all as read |
| `/api/notifications/user/[userId]` | GET | ✓ | List user's notifications |
| `/api/notifications/user/[userId]/unread` | GET | ✓ | List unread |

### Payments — Wompi (`/api/payments/`)

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/payments/create-intent` | POST | ✓ | Create payment intent + Wompi reference. **Price computed server-side** — client `amount` ignored. Optional `couponCode`: the server validates it, reserves a `RESERVED` redemption keyed by the reference, signs the **discounted** total and freezes the pricing snapshot in `payment_intents.metadata`. Answers `409 { error: COUPON_* }` when the coupon is rejected. **100 % coupon** (`isFreePricing`): no Wompi intent — `session-checkout.service.bookFreeSession` persists the intent (`metadata.free = 'true'`), books the session and writes a `paid` payment with `amount 0` / `wompiId null` under the fresh hold, then answers `{ free: true, reference, session, payment, pricing }`; a refused slot releases the hold and answers `409 { error: SESSION_CONFLICT \| OUTSIDE_AVAILABILITY \| MAX_SESSIONS_REACHED \| COURSE_NOT_OFFERED }` |
| `/api/payments/create-intent` (group) | POST | ✓ | Optional `groupSize` (1–6, people counting the student) and `inviteEmails` (≤ `groupSize − 1`; never the student or the tutor). The tutor's `schedules.max_group_size` is enforced before charging (`409 GROUP_SIZE_NOT_ALLOWED`, a slot-policy code: relaxed after an approved charge). Charge = base + `groupSurcharge` (`group-session.js`: 10 % of the price per hour, rounded to the peso, × extra people × hours; `GROUP_SURCHARGE_RATE`). A coupon is applied to the **base** only (`coupon-math.withSurcharge`); with a 100 % coupon the surcharge still goes through Wompi. `groupSize`, `groupSurcharge` and `inviteEmails` are frozen in `payment_intents.metadata` and read back from there at fulfilment (`readGroupSnapshot`): the session is created `Group` with `maxCapacity = groupSize` and the invitations are written idempotently. `400 GROUP_SIZE_INVALID \| INVITE_INVALID_EMAIL \| INVITE_DUPLICATE \| INVITE_SELF \| INVITE_TOO_MANY` |
| `/api/payments/validate-coupon` | POST | ✓ | Needs `tutorId` (the price is the tutor's). Optional `groupSize`: the preview adds the group surcharge untouched. Coupon preview for the checkout ("Antes · Ahora · Ahorras"). Rate-limited 20/min per user. Reserves nothing; never exposes limits or counters. `{ valid:false, reason }` for rejections |
| `/api/payments/confirm-payment` | POST | ✓ | Confirm a completed payment. Expected amount = the amount **frozen in the stored PaymentIntent** (`checkout.js` `expectedAmountCents`); legacy session intents without a frozen amount fall back to the course price recomputed now − the stored coupon snapshot's discount. Never the client body. **Wompi unreachable** (lookup retried 3× in `wompi-api.service`, then `PROVIDER_UNAVAILABLE`): pins `metadata.pendingTransactionId` on the caller's own intent, reports `provider_fetch_error` to Sentry and answers `503 { error: 'PROVIDER_UNAVAILABLE', retryable: true, reference }` — the client (`PaymentService.confirmWompiPayment`) retries 4×. Any confirmation failure after an APPROVED widget result (503, 409, 500…) shows the student the same box — "Recibimos tu pago, pero la sesión no quedó registrada", the reference and a WhatsApp button to support (`SUPPORT_CONFIG.contact.whatsappNumber`, prefilled with the reference) — **never the technical error**, and **without unlocking the form** (a second payment is the failure mode) |
| `/api/payments/webhook` | POST | — | Wompi webhook (HMAC-verified before any mutation). Same reconciliation; booking metadata + coupon snapshot come from the persisted intent. Processing errors answer 200 (no Wompi retry), except an unexpected error while fulfilling an **event** intent, which answers 500 so Wompi re-sends the event (see "Payment contract" below). A failed re-fetch from Wompi (`PROVIDER_UNAVAILABLE`) answers **503** so Wompi re-sends the event (30 min, 3 h, 24 h) instead of losing the payment |
| `/api/payments/test-webhook` | POST | — | Local webhook simulation |
| `/api/payments/[id]` | GET | ✓ | Payment details |
| `/api/payments/student/[email]` | GET | ✓ | Payments by student email |
| `/api/payments/tutor/[tutorId]` | GET | ✓ tutor | The authenticated tutor's payments (the URL id is ignored). Each one carries `tutorPayoutState` (`paid`, `owed`, `under_review` (open "No llegó" report), `upcoming`, `awaiting_student`, `canceled`, `failed`, `not_applicable`; `src/lib/payments/tutor-payout-state.js`), where `owed` matches what `/api/admin/payouts` lists as pending (`lateCancellation` marks the 40 % of a session canceled in the last hour), and `tutorPayoutAt`; `tutorOwed` (stored share), `tutorPayoutBase` and `groupSurcharge` let the screen show the commission each payment had (`fees.js` `commissionPctOf`); `noShowPenalty` and `studentNoShow` explain an unusual share; `sessionStart`, `sessionEnd` and `sessionStatus` say which day the money counts on and how many hours were given. The admin's note stays out |

### Admin — Panel sign-in (`/api/admin/auth/`)

The admin panel's own session, separate from the public site's. Only accounts with `role = 'ADMIN'` get one. Used by the Admin-Calico repo; the monolith's panel still uses the site session. Design and rationale: [docs/SEPARACION.md](../SEPARACION.md), decision 4.

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/admin/auth/login` | POST | — | `{ email, password }`. Sets the `calico_admin_token` cookie (HttpOnly, SameSite=Strict; JWT with `aud: "calico-admin"`) and returns `{ user: { id, email, name, role, profilePictureUrl } }`; the token is never in the body. `400 INVALID_INPUT` · `401 INVALID_CREDENTIALS` · `403 EMAIL_NOT_VERIFIED` / `ACCOUNT_DISABLED` / `NOT_ADMIN` (no cookie on any failure) · `429` (10 attempts / 15 min per IP) |
| `/api/admin/auth/google` | POST | — | `{ idToken }`. Same result and errors, plus `401 INVALID_GOOGLE_TOKEN`. Looks the account up by Google id, then email; never creates or links accounts (unknown account → `403 NOT_ADMIN`) |
| `/api/admin/auth/me` | GET | panel session | The signed-in admin. `401 ADMIN_SESSION_REQUIRED` without a panel session (a public-site session does not count) |
| `/api/admin/auth/logout` | POST | — | Clears `calico_admin_token` only; the public-site cookie is untouched |

Which cookie identifies the caller: a request carrying `x-calico-app: admin` (set by Admin-Calico's `src/proxy.js` on every `/api/*`) is identified by `calico_admin_token`; any other request by `calico_auth_token`. There is no fallback between the two. `requireAdminUser` accepts either session by default (monolith); with `ADMIN_SESSION_ONLY=true` (fixed in Back-Calico's `next.config.mjs`) it accepts **only** the panel session, so `/api/admin/*` answers 401 to a public-site session even of an ADMIN account.

### Admin — Tutor management (`requireAdminUser`)

| Route | Method | Description |
|---|---|---|
| `/api/admin/tutors/pending` | GET | Pending applications + user + requested subjects |
| `/api/admin/tutors` | GET | Approved tutors (`?status=active\|suspended`, `?search=`, `?courseId=` — only tutors approved for that course) |
| `/api/admin/tutors/[userId]` | GET | Tutor detail (profile, per-course status, latest application with `hasGrades`, never the key) |
| `/api/admin/tutors/[userId]/grades` | GET | Signed URL (5 min) of the grades in the latest application; `404 GRADES_NOT_FOUND` |
| `/api/admin/tutors/[userId]/approve` | POST | Approve a subset of courseIds (rest → Rejected) |
| `/api/admin/tutors/[userId]/reject` | POST | Reject application (reason required) |
| `/api/admin/tutors/[userId]/suspend` | POST | `{ reason }` → suspends, then cancels each `Pending`/`Accepted` session of the tutor that has not started through the admin cancellation (`cancelFutureSessionsOfTutor`, see `/api/admin/sessions/:id/cancel`): Calendar event cancelled, students emailed + notified with a fixed student-facing reason (not the admin's), paid ones in Finanzas → Devoluciones, one `SESSION_CANCEL` audit row each with `trigger: 'TUTOR_SUSPENDED'`. The tutor gets only the suspension email. Sessions already paid out to the tutor are skipped. Best-effort: the suspension stands if a cancellation fails. Answers `user` (no secrets) with `cancelledSessionsCount` and `sessionCancellation { canceled, skipped, failed, calendarFailed, emailsFailed, refundsPending, incomplete? }` |
| `/api/admin/tutors/[userId]/reinstate` | POST | Lift suspension |
| `/api/admin/tutors/[userId]/courses` | POST | Assign courses to an approved tutor |
| `/api/admin/tutors/[userId]/courses/[courseId]` | PUT | Set a single tutor↔course status |
| `/api/admin/tutors/availability-reminder` | POST | Bulk "publish your schedule" reminder (email + in-app) to every active tutor hidden from students for lack of free hours (`isListed === false` with `availability` among `hiddenReasons`); optional `{ userIds }`; skips tutors reminded within `AVAILABILITY_REMINDER_COOLDOWN_DAYS` and those hidden only for the missing photo (`ONLY_MISSING_PHOTO`); 503 until the Brevo template id is set |
| `/api/admin/tutors/[userId]/availability-reminder` | POST | Same reminder to one tutor, no cooldown; 400 `ALREADY_LISTED` if the tutor is visible, 400 `ONLY_MISSING_PHOTO` if only the photo hides them |
| `/api/admin/tutors/semester-restart` | GET/POST | Semester restart (plan F9.8, Personas → Tutores). GET: last restart, hours it would delete, and active tutors with the steps they are missing. `POST { confirm: true }`: deletes the `availabilities` of every approved tutor in one transaction, keeps a copy in `semester_restarts.backup` and restarts their videos and rules; 409 `RESTARTED_RECENTLY` within an hour. Audited as `SEMESTER_RESTART` |
| `/api/admin/courses/[courseId]/recruit-tutors` | POST | "Pide esta materia" (plan F9.2, Personas → Reclutamiento): email + bell notice to every approved, active tutor of the course's career (own major, or already teaching another course of it, `Approved` or `Paused`) who does not have the course in any state. Skips tutors invited to the same course within `COURSE_RECRUIT_COOLDOWN_DAYS` (`RECENTLY_INVITED`). Returns `{ course, waiting, sent, failed, skipped }`; audited as `TUTOR_COURSE_RECRUIT`. 404 `COURSE_NOT_FOUND` · 409 `NO_WAITING_STUDENTS` / `COURSE_HAS_TUTOR` (re-checked on the server) · 503 if the Brevo template id is ever unset |
| `/api/admin/tutors/follow-up` | GET | Personas → Seguimiento (plan F9.1), read-only. `?period=current\|previous\|all` (default `current`: the Bogotá semester, Jan–Jun / Jul–Dec; 400 `INVALID_PERIOD` otherwise). Returns `{ period { key, from, to, label }, thresholds { rejected: 5, cancelledOrNoShow: 3 }, tutors: [{ id, name, email, suspended, held, rejected, cancelled, noShows: null, reasons, incidents[] }] }`, flagged tutors first. Counts per tutor (test courses excluded): `Rejected` sessions by `created_at`, and `Canceled` ones with `cancelled_by = tutor_id` by `cancelled_at`; `held` = held sessions in the period. Lists approved tutors plus anyone with an incident; each incident `{ id, kind: rejected\|cancelled, at, startTimestamp, course, reason, viaCalico }` (`viaCalico` = a `SESSION_CANCEL` audit row exists), capped at 500 |

### Admin — Metrics (`requireAdminUser`, in-process TTL 5 min cache)

| Route | Method | Description |
|---|---|---|
| `/api/admin/metrics/overview` | GET | KPI snapshot: sessions this week, Calico net this month (sessions + repasos dated this month **that already ended**, with `sessionsNetThisMonth` / `eventsNetThisMonth`), active tutors 30d, pending apps |
| `/api/admin/metrics/sessions?weeks=N` | GET | Weekly session series: `completed` (held, see below), `canceled`, `upcoming` (pending, or accepted and not over yet) |
| `/api/admin/metrics/revenue?months=N` | GET | Monthly revenue series: sessions (gross + exact Calico net, by payment date) and repasos already held (`eventCollected` / `eventTutorPayout` / `eventWompiFee` / `eventNet`, by repaso date; no projections), plus `totalNet` |
| `/api/admin/metrics/event-earnings?months=N` | GET | Per-repaso earnings (published events from N months ago on, upcoming included): collected, tutor payout (base + extras, split per tutor, already paid), Wompi fee, Calico net; `totals.held` / `totals.upcoming` and the `policy` behind them |
| `/api/admin/metrics/top-courses?days=N&limit=K` | GET | Most-requested courses |
| `/api/admin/metrics/active-tutors?days=N&limit=K` | GET | Top tutors by sessions held |
| `/api/admin/metrics/session-history?status=all\|scheduled\|completed\|canceled&limit=K&offset=N` | GET | Paginated session history (booked/held dates, student, tutor, length, status, charge + Calico net). Not cached |
| `/api/admin/metrics/retention?days=N&careerId=` | GET | Repeat-purchase KPIs + active users 7d |
| `/api/admin/metrics/retention/cohorts?months=N&careerId=` | GET | First-session cohorts (30/60/90-day return rate) |
| `/api/admin/metrics/profitability?days=N&departmentId=` | GET | Per-course Calico net, margin, net/session, break-even |

### Admin — Sessions operations (`requireAdminUser`, not cached)

Backs `/home/admin/tutorias`. Filters (zod, shared by both routes in `src/app/api/admin/sessions/_schemas.js`; invalid → 400): `status` (repeatable, `SessionStatusEnum`; none = all), `from` / `to` (Bogotá days `YYYY-MM-DD`, both inclusive, `from ≤ to`), `search` (≤ 100 chars, case-insensitive on student / tutor name or email and course code or name), `upcoming=true` (start ≥ now, soonest first; default latest start first), `missingMeet=true` (`Accepted` with no `google_meet_link`), `noShow=true` (with an undecided "No llegó" report; rows carry `noShowOpen`), `includeTest=true` (default: test courses excluded like the metrics; included rows carry `isTest`).

| Route | Method | Description |
|---|---|---|
| `/api/admin/sessions?…filters&limit=K&offset=N` | GET | `{ items, total, limit, offset }` (limit 1–100, default 25). Item: start/end, created, course, tutor and students (name + email), status, source, `payment { status, amount, viaWompi }` (no Wompi id), `meetLink`, `missingMeet`, `cancellation { at, reason, by: tutor\|student\|other }`, `isTest` |
| `/api/admin/sessions/export?…filters` | GET | Same filters and order as a `text/csv` attachment (`tutorias-YYYY-MM-DD.csv`), capped at 5,000 rows; Spanish headers, Bogotá local `YYYY-MM-DD HH:mm`, booleans `Sí`/`No`, formula injection neutralised |
| `/api/admin/sessions/:id` | GET | Detail panel of one row (`admin-session-detail.service`): tutor and students with email + phone, `topicsToReview`, `notes`, `meetLink`, the student's files (`session_attachments`, 15-min presigned `downloadUrl`, no S3 key), payments (`amount`, `status`, `viaWompi`, `tutorPayoutStatus`), `cancellation { at, reason, by }`, `reassign { allowed, blocker }` and `cancel { allowed, blocker }`. The tutor's material is `/api/sessions/:id/materials` (admins can list/download/upload) |
| `/api/admin/sessions/:id/reassign` | GET | `{ candidates: [{ id, name, email, busy }] }`: tutors offering the course today (`findOfferingTutorsForCourse`) minus the current tutor and the students; `busy` = an active session overlapping this one (no buffer) |
| `/api/admin/sessions/:id/reassign` | POST | `{ tutorId, reason? }` → hands the session to another tutor. Blocked (409) unless `Pending`/`Accepted`, not ended, every payment `tutorPayoutStatus = pending`, no hours package, no reviews; refused for the same tutor, a student of it, a tutor not offering the course (400) or one with an overlapping session (409 `SESSION_CONFLICT`). One transaction moves `sessions.tutor_id` and `payments.tutor_id` (guarded on the old tutor; 409 `SESSION_CHANGED` if it moved meanwhile), audited as `SESSION_REASSIGN_TUTOR`. Then, never undoing it: the Calendar event keeps its id and Meet link and swaps the tutor attendee (`sendUpdates: 'all'` → invite to the new tutor, cancellation to the old one), template-7 "tutoría confirmada" to the new tutor and the students, in-app `session_confirmed` to the new tutor and `session_reassigned` to the old tutor and the students. Answers `{ session, calendar: updated\|failed\|none, emailsSent, emailsFailed }` |
| `/api/admin/sessions/:id/cancel` | POST | `{ reason, requestedBy? }` (reason 5–500 chars; `requestedBy` = `calico` (default) \| `tutor`, 422 `INVALID_REQUESTER` otherwise) → Calico cancels the session, with no 6-hour limit (also one that ended without being given). Blocked (409) unless `Pending`/`Accepted` (`SESSION_NOT_CANCELABLE`) and every payment `tutorPayoutStatus = pending` (`TUTOR_ALREADY_PAID`). Guarded update to `Canceled` with `cancelled_at`, `cancelled_by` (the admin id, or the tutor id when `requestedBy = 'tutor'`, so it counts in `/api/admin/tutors/follow-up`), `cancellation_reason` (409 `SESSION_CHANGED` if it moved meanwhile), audited as `SESSION_CANCEL` by the admin with `payload.requestedBy`. Then, never undoing it: the Calendar event is cancelled, the template "tutoría cancelada" goes to the tutor and the students, in-app `session_cancelled` to all of them (`metadata.cancelledBy = 'calico'`; when the tutor asked, the students' says `cancelledBy: 'tutor'` with `tutorName` and the tutor's "como lo pediste" with `requestedBy: 'tutor'`). Tutor stats are untouched (earnings are only credited on completion). Stored as rule `Full`: a paid session waits in Finanzas → Devoluciones for its whole amount; the student picks the refund method from their history through `PUT /api/sessions/:id/cancel` (accepted whenever the cancellation was not theirs). Answers `{ session, calendar: deleted\|failed\|none, emailsSent, emailsFailed, refundPending }` |
| `/api/admin/sessions/:id/reschedule` | GET | `{ siblings: [{ id, startTimestamp, endTimestamp, meetLink }] }`: other `Pending`/`Accepted` sessions of the same tutor with any of the same students that have not ended and own a Calendar event with a Meet — the form offers sharing one's Meet when the new time lands back to back with it |
| `/api/admin/sessions/:id/no-show` | POST | `{ outcome, startTimestamp?, note? }` → decides the open "No llegó" report (`session-no-show.service.decide`). `outcome`: `studentAbsent` (session `Completed`, `tutor_payout_amount` = `studentNoShowTutorAmount`, pending reviews deleted), `tutorRefund` (admin cancellation with `cancelled_by` = tutor), `tutorReschedule` (admin reschedule to `startTimestamp`; 422 `START_REQUIRED`), `dismiss`. 409 `NO_OPEN_REPORT`, `TUTOR_ALREADY_PAID`, `SESSION_CHANGED` and the ones of cancel/reschedule; if that step fails the report goes back to `Reported`. Audited as `SESSION_NO_SHOW_DECIDE`. While a report is open, cancel, reschedule and reassign answer 409 `NO_SHOW_OPEN` |
| `/api/admin/sessions/:id/chat` | GET | The whole chat, open or closed, until it is deleted: `{ deletesAt, messages: [{ id, body, senderName, fromTutor, flags, createdAt, reviewedAt, reviewedBy }] }` |
| `/api/admin/sessions/:id/chat/review` | POST | `{ until }` (createdAt of the last message seen) → marks the alerts up to there as reviewed; a later one keeps waiting. Audited as `SESSION_CHAT_REVIEW`. Unreviewed alerts feed the `chatAlerts` card of `/api/admin/inbox` and the `chatAlert=true` filter of `/api/admin/sessions` (which then includes test courses) |
| `/api/admin/sessions/:id/reschedule` | POST | `{ startTimestamp, shareMeetWithSessionId? }` → Calico moves the session to a new start keeping its duration, payment and Calendar event. No limit on the old slot (also one that passed without being given); the new start must be in the future (`START_IN_PAST`) and differ (`SAME_TIME`). Blocked (409) unless `Pending`/`Accepted` (`SESSION_NOT_RESCHEDULABLE`) and every payment `tutorPayoutStatus = pending` (`TUTOR_ALREADY_PAID`); 409 `SESSION_CONFLICT` if the tutor has another active session overlapping the new range. `shareMeetWithSessionId` must be one of the GET siblings (`MEET_NOT_SHAREABLE`, also when the session has no Calendar event) ending exactly at the new start or starting exactly at the new end (`MEET_NOT_ADJACENT`). Guarded update of start/end (409 `SESSION_CHANGED`), audited as `SESSION_RESCHEDULE` (`from`, `to`, `sharedMeetWith`). Then, never undoing it: the Calendar event is patched with `sendUpdates: 'all'` (Google tells tutor and students); when sharing, the sibling's `conferenceData` is copied onto it (`conferenceDataVersion: 1`) and `google_meet_link` is updated only if the returned `hangoutLink` matches. No Brevo email or in-app notification. Answers `{ session, calendar: updated\|failed\|none, meet: shared\|failed\|null }` |
| `/api/admin/payments/unbooked` | GET | "Pagos sin tutoría": unconsumed `payment_intents` with `metadata.sweep.status = 'APPROVED'` (verdict of the payments sweeper: `{ status, transactionId, outcome, reason, checkedAt }`; `status` null = Wompi could not be asked; the sweeper also writes it on consumed intents, which stay out; `NEEDS_ATTENTION` is never re-swept, so only a reconcile or a refund clears it) or with a `pendingTransactionId` pinned by confirm-payment on an intent older than 15 min; newest first, ≤ 200. Item: reference, kind, student (name + email), tutor + course or event, slot start, frozen amount, Wompi transaction id (sweep's, else the pinned one), sweep verdict. Retry each one through `/api/admin/payments/reconcile` |

### Admin — Users directory (`requireAdminUser`)

| Route | Method | Description |
|---|---|---|
| `/api/admin/users?role=&search=` | GET | All users, searchable, role-filtered. Safe select only |
| `/api/admin/users/[userId]` | GET | Full profile: identity + activity stats + recent sessions |

### Admin — Payouts & Audit (`requireAdminUser`)

| Route | Method | Description |
|---|---|---|
| `/api/admin/payouts?view=` | GET | Tutor payouts. `byTutor`: digest of what is owed, with `typeCounts` and `sessions` (date and course of what each payment covers, oldest first) per tutor. `flat`: page of payments with `paymentType` (`wompi` / `manual` / `package` / `courtesy`) and `tutorPayoutStatus`, filtered by `payout=pending\|paid\|all` and `type=all\|wompi\|manual\|package`. **Owed** = the student paid, the tutor was not paid yet and the session happened: `Completed`, or `Accepted` with `end_timestamp` past (`payouts.repository.payableSessionWhere`), because no screen marks a session Completed; or `Canceled` with rule `Late`, payable right away. Sessions with an open "No llegó" report stay out. Reading either view first charges the pending no-show penalties (`no-show-penalty.service.settlePenalties`, also in the tutor's own payments and dashboard and in the daily `complete-sessions` cron); `byTutor` also returns `pendingPenalties`, and payments carry `penaltyAmount`. Test courses are left out. The Wompi fee applies only to real Wompi charges |
| `/api/admin/payouts/[paymentId]/mark-paid` | POST | Mark one payout transferred |
| `/api/admin/payouts/bulk-mark-paid` | POST | Mark many payouts transferred. Only moves payments the student paid and the tutor was not paid for yet, and takes them off the tutor's `next_payment`; `count` says how many moved |
| `/api/admin/payments/reconcile` | POST | Body `{ transactionId? , reference? }`. Replay an APPROVED Wompi transaction that never produced its payment + session (Wompi API down at confirmation): re-fetches it with the private key and runs the standard reconcile + fulfil; idempotent on `wompi_id` (`ALREADY_PROCESSED`). With only `reference`, uses the `pendingTransactionId` pinned by confirm-payment. Maps `TRANSACTION_NOT_FOUND`/`NO_PENDING_TRANSACTION`/`INTENT_NOT_FOUND` → 404, `PROVIDER_UNAVAILABLE` → 503, `AMOUNT_MISMATCH` and booking business codes → 409. Audit `PAYMENT_RECONCILE`. Runbook: `docs/ops/payments-recovery.md` |
| `/api/admin/payments/record-external-charge` | POST | Body `{ wompiId, paymentId? \| sessionId? }`. Convert a **courtesy** payment (100 % coupon: `amount 0`, `wompiId null`) into the real charge when Wompi did collect the money under `wompiId` (lost payment re-booked with a courtesy coupon). Verifies the transaction with the private key (APPROVED, `amount_in_cents` = list price × 100), then atomically sets `amount = tutorPayoutBase = originalAmount`, `discountAmount 0`, `couponId null`, links `wompiId`, releases the coupon redemption (`RELEASED`, `paymentId null`) and marks the transaction's original intent consumed. Codes: `NOT_FOUND`/`TRANSACTION_NOT_FOUND` 404, `ALREADY_CHARGED`/`NOT_COURTESY`/`WOMPI_ID_IN_USE`/`NOT_APPROVED`/`AMOUNT_MISMATCH` 409, `PROVIDER_UNAVAILABLE` 503. Audit `PAYMENT_EXTERNAL_CHARGE` (before/after) |
| `/api/admin/audit` | GET | Paginated audit log (filters: action, adminId, targetType, from, to) |

### Jobs (`requireAdminSecret` / `x-admin-secret`, called by external schedulers)

| Route | Method | Description |
|---|---|---|
| `/api/jobs/tutor-timeouts` | POST | Sessions their tutor did not answer, every 5 min from a Google Apps Script (`x-admin-secret`); no body. Closes them, tells the students and sends the 20-minute reminder (`tutor-timeout.service.js`). Up to 50 sessions per step. Answers `{ success, expired, notified, reminded, failed, studentHours }`. Runbook: `docs/ops/tutor-timeouts.md` |
| `/api/jobs/reconcile-payments` | POST | Payment sweeper, every 10 min from a Google Apps Script; no body. Unconsumed payment intents (both kinds) created 10 min – 48 h ago, max 40 per run, least recently checked first; skips intents whose `metadata.sweep` has a final Wompi status (`DECLINED`/`VOIDED`/`ERROR`) or `NEEDS_ATTENTION`. Searches Wompi by reference (`findTransactionsByReference`); an APPROVED charge is booked with `reconcileTransaction` unless the session slot already started (`SLOT_PASSED`) or the student already has a live session with the same tutor and course created after the intent (`POSSIBLE_MANUAL_DUPLICATE`) → `NEEDS_ATTENTION`. Writes `metadata.sweep = { status, transactionId, outcome, reason, checkedAt }` (JSONB merge). Sentry: `sweeper_rescued` (error), `paid_not_booked` (fatal), `sweeper_error` (warning). Answers `{ success, checked, deferred, counts, items }`; `maxDuration` 60 s. Runbook: `docs/ops/payments-sweeper.md` |
### Admin — Manual sessions (`requireAdminUser`)

Sessions arranged outside the app (`sessions.source = 'ManualAdmin'`). Business codes travel as `error`; the map is in `src/app/api/admin/manual-sessions/_shared.js`.

| Route | Method | Description |
|---|---|---|
| `/api/admin/manual-sessions/tutors?courseId=` | GET | Tutors offering the course today: approved, active, course `Approved`. Does not apply the student listing rule on free hours |
| `/api/admin/manual-sessions/availability?tutorId=` | GET | `{ timeZone, days: [{ date, slots: [{ startTimestamp, time, durations }] }] }`. Same rules as a student booking (`src/lib/availability/manual-session-slots.js`): published blocks, hourly starts from the block's start, the tutor's buffer and daily maximum, from now to 60 days ahead. `durations` are the ones of 60 / 90 / 120 min that fit |
| `/api/admin/manual-sessions/students?q=` | GET | At least 3 characters. `{ students: [{ name, external, phoneNumber, whatsappTag, email }] }`, at most 6: people matching by email or name (anonymous students only by email), registered first. A whole email comes first, which is how the form says it is already registered |
| `/api/admin/manual-sessions?limit=&offset=` | GET | Page of manual sessions with the student's contact, the payment and `hasProof` (never the S3 key) |
| `/api/admin/manual-sessions` | POST | Body `{ tutorId, courseId, student: { email, phoneNumber?, whatsappTag? }, startTimestamp, durationMinutes, notes? }`. Recomputes the slot (`SLOT_NOT_AVAILABLE` 409), prices it from the course (any `amount` is ignored), creates the session `Accepted` + the Meet event + a `pending` payment, and emails template 7 to the student and the tutor. Returns `{ session, createdStudent, calendarWarning, emails: { student, tutor } }`: a failed email or a missing Meet link does not undo the session, the page warns. Audit `MANUAL_SESSION_CREATE` |
| `/api/admin/manual-sessions` (exceptional slot) | POST | Optional `exceptionalSlot: true` ("Horario excepcional" in the form, a time already agreed with the tutor): skips the tutor's availability, max hours per day and buffer, so a tutor with no availability yet can be booked. Only a start in the past (`SLOT_IN_PAST` 400) or an overlap with another active session of the tutor (`SESSION_CONFLICT` 409, atomic on insert, no buffer) refuse it. The form takes a Bogotá date + time and any allowed duration. Audit payload carries `exceptionalSlot: true` |
| `/api/admin/manual-sessions` (packages) | POST | Optional `packageId` (an `ACTIVE` package of the same student, tutor and course with the hours left: `PACKAGE_MISMATCH`, `PACKAGE_CLOSED`, `PACKAGE_HOURS_EXCEEDED`) or `newPackageHours` (3–100, creates the package with this first session; discarded if the booking fails; `409 PACKAGE_TUTOR_DECLINED` when the tutor does not agree, `schedules.accepts_packages`). `GET /api/admin/manual-sessions/tutors` returns `acceptsPackages` per tutor. Not combinable with `couponCode` (`PACKAGE_WITH_COUPON`). The payment gets `amount = list − discount` and `tutor_payout_base = list − discount × tutor share`. Audit `SESSION_PACKAGE_CREATE` |
| `/api/admin/manual-sessions/packages` | GET | Every package with hours used / left (canceled sessions do not count) and `settlementAmount`: what the student would owe back if it closed now |
| `/api/admin/manual-sessions/packages/[packageId]/close` | POST | Closes an `ACTIVE` package and records `used_minutes` + `settlement_amount`. Audit `SESSION_PACKAGE_CLOSE` |
| `/api/admin/manual-sessions/[sessionId]/payment-proof/presigned-url` | POST | Body `{ mimeType, fileSize }` (PNG, JPEG or WebP, max 10 MB). Presigned PUT; the browser sends the returned `contentType` and `x-amz-tagging: status=unconfirmed` |
| `/api/admin/manual-sessions/[sessionId]/payment-proof` | POST | Body `{ s3Key }`. Checks the key belongs to this session and the object exists, then atomically marks the payment `paid` and credits the tutor's `next_payment`, and moves a session that already ended to `Completed` (an anonymous student gets no review prompts; one still to come stays `Accepted` and reaches the payouts by date once it ends); repeating it with the same key is a no-op. Refuses canceled sessions (`SESSION_NOT_PAYABLE`). Audit `MANUAL_SESSION_PAYMENT_CONFIRM` |
| `/api/admin/manual-sessions/[sessionId]/payment-proof` | GET | `{ url }`: presigned GET valid for 5 minutes |

The student is resolved by phone and email: an existing account keeps the session (a registered one wins over an earlier external one; two different registered accounts answer `STUDENT_CONTACT_CONFLICT`), otherwise an external user named `Anónimo` is created (`kind = 'ExternalTemporary'`, no password), who must leave a phone or a WhatsApp tag (`STUDENT_CONTACT_REQUIRED`; a bad one answers `INVALID_STUDENT_PHONE` / `INVALID_WHATSAPP_TAG`). What is typed updates the user on file: the tag always; phone and email on an external user; on a registered account only a phone it lacks, never replacing what its owner wrote. The audit entry lists the updated fields (`contactFieldsUpdated`). The link always goes to the email typed in the form. A paid manual payment counts as revenue in the month of `payments.created_at`, that is, when the session was registered, not when the proof was uploaded.

### Admin — Coupons (`requireAdminUser`)

| Route | Method | Description |
|---|---|---|
| `/api/admin/coupons?status=&search=` | GET | Coupons with usage stats and computed status (`active / scheduled / inactive / expired / exhausted / deleted`). `stats.tutorCost` / `calicoCost` split who paid for the discount; a `SHARED` use costs the tutor the share its payment stored (`coupon.repository` `usageStatsByCoupon` → `tutor_cost_shared`), so old uses stay at 85 % |
| `/api/admin/coupons` | POST | Create (zod-validated). Creator = `auth.sub`. Audit `COUPON_CREATE` |
| `/api/admin/coupons/[id]` | GET | Detail + every redemption (user, date, status, session, original / discount / paid, who absorbed) |
| `/api/admin/coupons/[id]` | PUT | Partial update; `{ isActive }` toggles. Code locked once used. Audit `COUPON_UPDATE` with before/after |
| `/api/admin/coupons/[id]` | DELETE | Soft-delete if it has redemptions, hard-delete otherwise. Audit `COUPON_DELETE` |

Test courses (`METRICS_EXCLUDED_COURSE_CODES` in `src/lib/repositories/metrics-exclusions.js`, today `TEST123`) stay bookable but are excluded from every `/api/admin/metrics/*` number (Dashboard and Crecimiento): sessions, revenue, profitability, rankings, retention and the session history. Payouts and per-user admin views still include them; the sessions operations listing excludes them unless `includeTest=true`. Only admins see them: `GET /api/courses` leaves them out (an admin adds `?includeTest=1`, never cached by the CDN), and their detail, availability and tutor listings answer empty or 404 to everybody else (`src/lib/auth/test-course-access.js`). Nobody else can pay for one either: `create-intent` and `packages/checkout` answer 404 before charging. Confirming a charge already approved is not blocked.

**A session counts as held** in the Dashboard (sessions this week, weekly series, top courses, top tutors) when it is `Completed`, or `Accepted` and past its `end_timestamp` (`metrics-exclusions.heldSession`, the raw SQL twin of `payouts.repository.payableSessionWhere`), because no screen marks a tutoring session as Completed. The history keeps showing the real status: its `completed` filter is still the `Completed` status only. Money does not follow this rule: it only counts `paid` payments. The Growth queries still use `Completed` alone.

Money aggregates (`/api/admin/metrics/*`, `/api/admin/payouts`, `/api/admin/users/[userId]`) expose `listGross`, `discount`, `discountCalico` / `discountShared` alongside `gross` (charged); tutor payouts are computed on `tutor_payout_base`. In the Dashboard and Crecimiento metrics only real Wompi charges (`payments.wompi_id IS NOT NULL`) carry the Wompi fee — manual sessions keep Calico's full commission.

**Repaso earnings** (`src/lib/payments/event-earnings.js`, the only place that computes them) follow the rule stored on each event (`events.earnings_rule`): `LEVEL_BASED` for every repaso created since Dec 2026 (minimum per tutor from the course level, stored in `tutor_min_payout`; 11 students; 30 % of the net of each student after the 11th; numbers and suggested price in `src/shared/payments/repaso-pricing.js`; a repaso that took place without being cancelled pays the minimum even below 11), `MIN_OR_SHARE` for the ones before it and `LEGACY` for the oldest (both in `docs/specs/finance-ledger.md`). `LEGACY`: a published event below `minConfirmed` (8) confirmed registrations is not held and earns nothing. From the minimum on, the tutors are owed `tutorHourlyRate` (60 000) × the event's hours plus `extraStudentTutorShare` (70 %) of what each confirmed student beyond the minimum paid (confirmation order), split equally among the event's tutors. A repaso that collected nothing owes its tutors nothing, whatever its headcount (Calico net 0), and the minimum does not apply to it: with any confirmed attendee it counts as held. The exception is a free repaso (price 0) with `tutor_min_payout` set: each tutor is owed that amount, Calico net is `−n × M` (a loss, flagged `subsidized`), and the hourly fallback never applies. Calico absorbs the Wompi fee of every charge of a Wompi event (approval events are manual: no fee). Calico net = Σ `final_amount` of confirmed registrations − tutors' total − Wompi fees. The numbers live in `EVENT_EARNINGS_POLICY`; the pool and split rules are injectable functions, so the model can change without touching callers. Repasos are bucketed by `starts_at` (UTC month, like the session series) and only add to the Dashboard net (KPI and monthly series) once `ends_at` has passed; the per-repaso table also lists upcoming ones as a projection. `event_tutor_payouts` stay the record of what was actually transferred.

### Events (`/api/events/`, `/api/me/`, `/api/tutor/events`)

Spec: [`../superpowers/specs/2026-10-03-eventos-design.md`](../superpowers/specs/2026-10-03-eventos-design.md). Public routes are keyed by `[slug]`; admin routes by `[id]` (Next allows one dynamic segment name per level). Identity is always `auth.sub`. Public/student errors answer `{ success: false, error: '<CODE>' }`.

| Route | Method | Auth | Description |
|---|---|---|---|
| `/api/events` | GET | public | Listed, published, upcoming events. `{ success, events }`, `s-maxage=30` |
| `/api/events/[slug]` | GET | optional (`tryAuthenticateRequest`) | `{ success, event, myRegistration }`, `private, no-store`. `Draft` → 404 `EVENT_NOT_FOUND`. `meetingUrl` only for a `Confirmed` viewer of a non-canceled event; tutors get it from `/api/tutor/events`, admins from the admin API |
| `/api/events/[slug]/meta` | GET | public | `{ success, meta: { title, description, coverImageUrl } }` for the page tags (link previews). Called by the front's server (`generateMetadata` of `/eventos/[slug]`), never the browser. `Draft` or unknown → 404 `EVENT_NOT_FOUND`. `s-maxage=300` |
| `/api/events/[slug]/register` | POST | `authenticateRequest`, 10/min | Free registration. Body `{ marketingOptIn?, source? }` (invalid `source` dropped). 201. Idempotent. One of the event's own tutors → 409 `EVENT_TUTOR` |
| `/api/events/[slug]/checkout` | POST | `authenticateRequest`, 10/min | Paid checkout. Same body. `{ success, checkout }` = Wompi widget params (`reference`, `amountInCents`, `publicKey`, integrity `signature`, customer). One of the event's own tutors → 409 `EVENT_TUTOR` |
| `/api/packages` | GET | `authenticateRequest`, always `auth.sub` | The student's prepaid packages: `{ id, status, closeReason, course, tutor, hours, remainingMinutes, amount, paidAt, expiresAt, lastDay, durations (lengths they can still book), refundable (COP they would get back today), refund }` |
| `/api/packages/checkout` | POST | `authenticateRequest`, 10/min | Buy a prepaid hours package. Body `{ tutorId, courseId, hours (3–100), acceptTerms: true }`; the price is computed on the server. `{ success, checkout }` = Wompi widget params + `purchase` (amount, discount, `expiresAt`) + customer. `400 TERMS_NOT_ACCEPTED \| PACKAGE_INVALID_HOURS \| NO_PRICE`, `404 COURSE_NOT_FOUND`, `409 SELF_BOOKING \| TUTOR_NOT_APPROVED \| COURSE_NOT_OFFERED \| PACKAGE_TUTOR_DECLINED`. |
| `/api/packages/[id]/sessions` | POST | `authenticateRequest`, only the buyer, 20/min | Book a session on the hours of a prepaid package; nothing is charged. Body `{ startTimestamp, endTimestamp, topicsToReview, attachments? }`; tutor and course are the package's. Same slot rules as any booking (strict: `409` with a booking refusal code). `package-booking.service` writes the session and its payment (`package_id`, no `wompi_id`, status `paid`) in one serializable transaction that updates the package row, so concurrent bookings cannot spend the same hour (`P2034` is retried). `{ success, session, payment: { id, amount }, package: { id, remainingMinutes } }`. `404 PACKAGE_NOT_FOUND`, `409 PACKAGE_CLOSED \| PACKAGE_EXPIRED \| PACKAGE_HOURS_EXCEEDED \| PACKAGE_DURATION_NOT_ALLOWED` (would strand 30 minutes) |
| `/api/packages/[id]/refund` | POST | `authenticateRequest`, only the buyer, 10/min | No screen calls it today (refunds are asked for on WhatsApp). Give a prepaid package back: 100 % in the first 5 business days (`src/shared/utils/business-days.js`), 95 % later, only with no hour used or booked and before it expires. Or, once Calico closed it, say how to receive the refund. Body `{ refundMethod: 'llave' \| 'nequi', refundMethodDetails }`. `404 PACKAGE_NOT_FOUND`, `409 PACKAGE_STARTED \| PACKAGE_EXPIRED \| PACKAGE_CLOSED` |
| `/api/admin/packages?status=&search=&limit=&offset=` | GET | `requireAdminUser` | Every prepaid package (Tutorías → Paquetes): `{ items, total, limit, offset }`, active first. `status` `ACTIVE \| CLOSED`, `search` on student, tutor or course. Item: hours, money, `lastDay`, `refund`, `forfeitedAmount`, `refundable` (100 % of the hours left), `openSessions` and `blocked { refund, tutor }` (the error code that action would answer, or null) |
| `/api/admin/packages/[id]/refund` | POST | `requireAdminUser` | The tutor cannot go on: close the package and give back 100 % of the hours left. Body `{ reason }`. `409 PACKAGE_HAS_SESSIONS` while a session is booked or a "No llegó" is open. Audited |
| `/api/admin/packages/[id]/tutor` | GET | `requireAdminUser` | `{ candidates: [{ id, name, email, acceptsPackages }] }`: the other tutors offering the course |
| `/api/admin/packages/[id]/tutor` | POST | `requireAdminUser` | The hours left go to another tutor who offers the course and accepts packages; price unchanged, sessions already given stay with the first tutor. Body `{ tutorId }`. Audited |
| `/api/events/[slug]/cancel-registration` | POST | `authenticateRequest`, 10/min | Body `{ refundMethod?, refundMethodDetails? }`. `{ success, refundable }` |
| `/api/events/[slug]/survey` | POST | `authenticateRequest`, 10/min | Body `{ sessionIndex?, attended, eventRating?, tutorRatings?: [{ tutorId, rating, comment? }], heardFrom, heardFromDetail?, wouldRecommend? }`. On a multi-day repaso `sessionIndex` (0–9) is required and picks the day, open from that day's end; the marketing questions are not asked there (ignored if sent). Elsewhere it must be absent or 0. `tutorRatings` covers exactly the event's tutors except the respondent (no self-review). `heardFrom` (`social`/`friend`/`calico`/`course_group`/`other`) is required from everyone; `heardFromDetail` (≤ 120) is kept only with `other`; `wouldRecommend` (`yes`/`maybe`/`no`) is required when `attended`, dropped otherwise. 201 |
| `/api/events/[slug]/attendance` | POST | `authenticateRequest`, 10/min | Join a free event that already ended through its private link. Body `{ code }`. Confirms the caller at 0 with `source = 'asistencia'`, under the event row lock; idempotent, revives a `Canceled` row, emails nothing. Wrong or closed code → 403 `ATTENDANCE_CODE_INVALID`; not ended, canceled or paid → 409 `EVENT_NOT_OPEN`; one of the event's own tutors → 409 `EVENT_TUTOR` |
| `/api/me/events` | GET | `authenticateRequest` | `{ success, registrations }` of the caller |
| `/api/me/pending-feedback` | GET | `authenticateRequest` | `{ success, item }`: one `event_survey` or `session_review` item, or `null`. `no-store` |
| `/api/tutor/events` | GET | `requireTutor` | `{ success, events }` the tutor teaches (read-only), each with `materialRating: { average, count }` (the students' stars for its material) |
| `/api/events/[slug]/materials` | GET | `authenticateRequest` | `{ success, materials, myRating }` (`id, fileName, mimeType, fileSize, url, createdAt`; `url` only on a link, never the S3 key; `myRating` = the caller's stars or null) for a `Confirmed` registrant **with a survey response**; otherwise 403 `MATERIALS_LOCKED`. `no-store` |
| `/api/events/[slug]/materials/rating` | PUT | `authenticateRequest`, 20/min | Body `{ rating: 1–5 }` → `{ success, rating }`: the registrant's stars for **all** the event's material; rating again changes it. Same gate as the downloads (403 `MATERIALS_LOCKED`); no material 409 `NO_MATERIALS`; bad body 400 `INVALID_BODY` |
| `/api/events/[slug]/materials/[materialId]/download` | GET | `authenticateRequest`, 30/min | `{ success, url, fileName }`: presigned GET, 5 min, `Content-Disposition: attachment` (on a link, its URL as it is). Same gate |

Approval events (`events.requires_approval`): `register` creates a `PendingApproval` row at the informative price (no Wompi, no email; idempotent; a `Rejected` row → 409 `REGISTRATION_REJECTED`; a profile without a phone → 409 `PHONE_REQUIRED`, since the team arranges the payment by phone — the confirmation step asks for it and saves it with `PUT /api/users/[id]` first), `checkout` answers 400 `EVENT_REQUIRES_APPROVAL`, `cancel-registration` also withdraws a `PendingApproval` request (never refundable). `myRegistration` gains `materials: { count, unlocked } | null` (only for `Confirmed`) and the public event `requiresApproval`. `/repasos` serves the same listing as `/eventos` (poster URL).

`events.attendance_code` (null = link closed) is only ever returned by the admin API; the public serializer picks its fields explicitly. `POST /api/auth/register` and `/api/auth/resend-verification` accept an optional `returnTo`: `sendVerificationEmail` sanitizes it and puts it in the verification link, and `/auth/confirm-email` lands there. A bad value is dropped, never an error.

Status codes: `EVENT_NOT_FOUND`, `MATERIAL_NOT_FOUND` 404; `MATERIALS_LOCKED`, `ATTENDANCE_CODE_INVALID` 403; `EVENT_NOT_OPEN`, `ALREADY_REGISTERED`, `NOT_REGISTERED`, `EVENT_TUTOR` (the caller tutors this event; register/checkout), `REGISTRATION_REJECTED`, `PHONE_REQUIRED`, `SURVEY_NOT_AVAILABLE`, `SURVEY_ALREADY_SUBMITTED` 409; `EVENT_IS_FREE`, `EVENT_IS_PAID`, `EVENT_REQUIRES_APPROVAL`, `REFUND_DETAILS_REQUIRED`, `INVALID_SURVEY`, `INVALID_BODY` 400; rate limit 429; anything else 500 `INTERNAL_ERROR`.

### Admin — Events (`requireAdminUser`)

Mutations write `admin_audit_log` (`EVENT_CREATE`, `EVENT_UPDATE`, `EVENT_PUBLISH`, `EVENT_CANCEL`, `EVENT_DELETE`, `EVENT_REMINDER`, `EVENT_SURVEY_REMINDER`, `EVENT_PAYMENT_REFUNDED`, `EVENT_TUTOR_PAYOUT`, `EVENT_REGISTRATION_APPROVE`, `EVENT_REGISTRATION_REJECT`, `EVENT_MATERIAL_UPLOAD`, `EVENT_MATERIAL_DELETE`, `EVENT_ATTENDANCE_LINK`, `EVENT_REVIEW_DELETE`). Domain errors carry a code mapped to: `VALIDATION_ERROR` 400, `NOT_FOUND` 404, `PRICE_LOCKED` 409, `INVALID_STATE` 409, `REMINDER_COOLDOWN` 429, `CALENDAR_ERROR` 502, `EMAIL_TEMPLATE_NOT_CONFIGURED` 503. Cover and course problems surface as `VALIDATION_ERROR` on fields `coverImageKey` / `courseId`.

| Route | Method | Description |
|---|---|---|
| `/api/admin/events?filter=` | GET | List (filter: draft / published / finished / canceled), with confirmed count and survey response rate |
| `/api/admin/events` | POST | Create a Draft (zod). 201 `{ event }` |
| `/api/admin/events/[id]` | GET / PATCH / DELETE | Detail / partial update (`coverImageKey`: omit = keep, `null` = remove; price and early-bird locked once any registration exists → `PRICE_LOCKED`) / delete (Draft only) |
| `/api/admin/events/[id]/publish` | POST | Validate, require future `startsAt`, create the Meet for `autoMeet` (failure → `CALENDAR_ERROR`, stays Draft) |
| `/api/admin/events/[id]/cancel` | POST | Body `{ reason? ≤ 300 }`. Cancels all registrations, queues a refund (`Pending`) for every payment with refund `None`, patches the calendar event to `status: 'cancelled'` (kept, not deleted), emails prior `Confirmed` registrants |
| `/api/admin/events/[id]/remind` | POST | Email all `Confirmed` registrants. `{ sent, failed }`. 1 h cooldown (`lastReminderAt`) |
| `/api/admin/events/[id]/survey-reminder` | POST | Email `Confirmed` registrants of an ended event without a response (on a multi-day repaso: missing the survey of some day), not reminded in 24 h. `{ sent, failed, skipped }` |
| `/api/admin/events/[id]/registrations` | GET | `{ registrations }`; `?format=csv` returns `text/csv` (booleans as `Sí`/`No`, timestamps as Bogotá local `YYYY-MM-DD HH:mm`, formula-injection neutralised) |
| `/api/admin/events/[id]/payments` | GET | `{ payments, totals }` (gross, Wompi fees, refunds pending/done, tutor payouts, net) incl. anomalies |
| `/api/admin/events/[id]/payments/[paymentId]/refunded` | POST | Mark a `Pending` refund `Refunded` → `{ payment }` |
| `/api/admin/events/[id]/attendance-link` | POST / DELETE | Open (free event that already ended, otherwise `INVALID_STATE`; idempotent, an open link keeps its code) / close the private attendance link. `{ event }` with `attendanceCode`. The code is never written to the audit log |
| `/api/admin/events/[id]/tutor-pay` | PATCH | `{ tutorMinPayout, tutorsUnpaid }` (both required; `''`/`0` = not set). Changes only the tutor pay of the repaso, also after it finished (the general PATCH is not offered then): no draft validation, no Meet, no emails. Canceled → `INVALID_STATE`. Audit `EVENT_UPDATE` with `tutorPay: true`. `{ event }` |
| `/api/admin/events/[id]/reviews/[reviewId]` | DELETE | Delete one review of this event and recompute the tutor's rating. The survey response stays. The audit log keeps the rating and the comment |
| `/api/admin/events/[id]/survey` | GET | `?session=N` picks the day of a multi-day repaso (default 0; a day that does not exist is 404). `{ results }`: `sessionIndex`, `sessionCount`, response rate, attendance rate (attended ÷ responses), averages, `reviews` (`[{ id, tutorName, studentName, rating, comment }]`), `heardFrom` / `recommend` (`[{ value, count }]`, every option in fixed order, unanswered rows left out) and `heardFromOther` (the "other" texts, newest first). The registrations CSV also carries "Cómo se enteró" (+ detalle) and "Lo recomendaría" |
| `/api/admin/events/[id]/tutor-payouts` | GET / POST | List / record `{ tutorId, amount, paidAt, note? }` (201 `{ payout }`) |
| `/api/admin/events/image/presigned-url` | POST | S3 presigned upload under `event-images/` |
| `/api/admin/events/[id]/registrations/[registrationId]/approve` | POST | Approval events, Published only: `PendingApproval`/`Rejected` → `Confirmed` (sets `reviewed_at`/`reviewed_by_id`, `confirmed_at`), under the event row lock. Before `endsAt` it sends the usual confirmation email. `{ registration, emailSent }` |
| `/api/admin/events/[id]/registrations/[registrationId]/reject` | POST | `PendingApproval`/`Confirmed` → `Rejected`. No email. `{ registration, emailSent: false }`. Wrong state / event without approval → 409 `INVALID_STATE` |
| `/api/admin/events/[id]/materials/from-post` | POST | Use the PDF of a post as material, Published events only. Body `{ postSlug }`. 201 `{ material }`. Stores a row with `post_slug` and the post's own key in `s3_key`: nothing is copied, and deleting the row leaves the object. Already in the event → `VALIDATION_ERROR` with rule `MATERIAL_DUPLICATE`; no such post or PDF → `NOT_FOUND` |
| `/api/admin/events/[id]/materials/link` | POST | Add an external link (the recording, a Drive folder…) as material, Published events only. Body `{ name, url }`. 201 `{ material }`. Only `https`, stored in canonical form, up to 2,000 characters; shares the limit of 30 materials with the files. Rules on `VALIDATION_ERROR`: `MATERIAL_LINK_NAME_REQUIRED`, `MATERIAL_URL_INVALID`, `MATERIAL_LIMIT`, `MATERIAL_DUPLICATE`. Audit-logged as `EVENT_MATERIAL_UPLOAD` with the `url` |
| `/api/admin/events/[id]/materials` | GET / POST | GET: materials in the order they were added, each with a `downloadUrl` (15-min presigned for a file, the URL itself for a link), and `rating: { average, count }` (the students' stars for the material). POST `{ s3Key, fileName }`: register an uploaded file (key must be under this event's folder, `headObject` checked, tag → `confirmed`). 201 `{ material }` |
| `/api/admin/events/[id]/materials/presigned-url` | POST | `{ fileName, fileSize }` → `{ uploadUrl, s3Key, contentType }` (Published events; ≤ 100 MB; ≤ 30 materials; type by extension: pdf, doc(x), ppt(x), xls(x), csv, txt, md, png, jpg, webp, zip, py, java, ipynb). The PUT must send the returned `contentType` and `x-amz-tagging: status=unconfirmed` |
| `/api/admin/events/[id]/materials/[materialId]` | DELETE | Removes the row, then the S3 object (best-effort; a post's file or a link has none to remove) |

Deviations from the design spec: the cover upload route is `/api/admin/events/image/presigned-url` (spec: `/image`); public reads live in `event.service`, admin in `event-admin.service`; registrations reuse the existing `pendingBooking` hand-off for the login return instead of a new store; one generic `sendEventEmail(key, …)` serves the four emails.

#### Payment contract (`PaymentIntent.kind`)

`payment_intents.kind` is `session` (default), `event` or `package`. A `package` intent (`PKG-<ts>-<rand>`) freezes hours, tier and price; `package-checkout.service.fulfilPaidPackage` creates the `session_packages` row and consumes the intent in one transaction, idempotent on `wompi_id` (a second charge on the same intent → `INTENT_CONSUMED`). `src/lib/services/session-checkout.service.js` owns the booking write shared by every session checkout (`recordPaidSessionBooking`: book → payment row (+ coupon redemption) → tutor balance → consume intent → notify. Booking runs in a `Serializable` transaction that `createSessionWithParticipant` runs up to 3 times when it loses a race with another booking of the tutor (`serialization-retry.js`); `wompi.service.processSuccessfulPayment` calls it after the Wompi checks, `bookFreeSession` calls it with amount 0 for 100 % coupons). `src/lib/payments/checkout.js` exports the building blocks and both the webhook and `confirm-payment` compose them: load the intent by `reference`, compute `expectedAmountCents({ stored, metadata })` (the **frozen** amount × 100; events: `finalAmount`), check it with `amountMatches(paid, expected)` (±1 cent), then `fulfilApproved(transaction, stored)` dispatches by `intentKind(stored)` (`session` → `WompiService.processSuccessfulPayment`, `event` → `event-checkout.service.fulfilPaidRegistration`). Deviation from the design spec §3.3: there is no single `reconcileApprovedTransaction`; each route runs the reconcile + dispatch sequence itself. Session checkouts now also reconcile against the frozen snapshot instead of the course's current price; persisting the intent is mandatory; an approved transaction with no stored intent falls back to the legacy recompute. Wompi's API base (sandbox vs production) follows the private key prefix (`prv_test_` → sandbox). Event references look like `EVT-<ts>-<rand>`. Fulfilment is idempotent on `event_payments.wompi_id`, locks the event row then the registration row, and flags `DUPLICATE`, `EVENT_CANCELED`, `REGISTRATION_CANCELED` (refund `Pending`) or `EARLY_BIRD_OVERRUN` (honoured, refund `None`). Because it is idempotent, the webhook answers **500** when fulfilling an event intent fails unexpectedly (DB timeout, `P2028`, connection reset…), so Wompi re-sends the event; business errors and `EVENT_REGISTRATION_MISSING` (the registration row is gone; fatal Sentry alert, manual refund) answer 200, and session intents keep answering 200 on any processing error. **Provider outage (2026-10-09 incident):** `wompi-api.service.fetchTransaction` retries transient failures (5xx, 429, timeout, network) 3× with back-off and then throws `PROVIDER_UNAVAILABLE`; the webhook answers 503 (Wompi re-sends), confirm-payment pins `pendingTransactionId` on the intent + answers a retryable 503, and `payment-reconcile.service.reconcileTransaction` (admin route `/api/admin/payments/reconcile`) replays the transaction through the same contract once Wompi is back. Reconcile by reference alone uses that pinned id. **Lost webhook (2026-11 incident):** `payment-sweeper.service` (`/api/jobs/reconcile-payments`) finds approved charges no confirmation path booked with the keyed search by reference (`wompi-api.service.findTransactionsByReference`) and books them through `reconcileTransaction`. Event-domain interactive transactions (register, checkout, fulfil, cancel, survey, admin cancel) run with `EVENT_TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 }` (`src/shared/events/event-rules.js`), since they all queue on the same event row lock.

### News / Announcements

| Route | Method | Description |
|---|---|---|
| `/api/news?limit=&offset=` | GET | **Public** paginated feed of published posts (pinned first, then by `publishedAt` desc). Returns `{ posts, total, hasMore }` to drive "load more". Only `isPublished = true`; never exposes drafts or author identity |
| `/api/admin/news` | GET/POST | (`requireAdminUser`) Editorial list incl. drafts / create post. Author is always `auth.sub`; audit-logged (`NEWS_CREATE`) |
| `/api/admin/news/[id]` | PUT/DELETE | (`requireAdminUser`) Partial update (first publish seals `publishedAt`; `imageS3Key: null` removes the image) / delete post + its S3 image. Audit-logged (`NEWS_UPDATE`/`NEWS_DELETE`) |
| `/api/admin/news/image/presigned-url` | POST | (`requireAdminUser`) Presigned S3 PUT for the post image (JPG/PNG/WebP ≤ 5 MB, key `news-images/{uuid}.{ext}`, tag `status=unconfirmed` until the post save confirms it) |

**News surfaces (why they sit where they do)**

| Surface | What it shows | Rationale |
|---|---|---|
| `/noticias` (public page, no login) | Full archive, 9 per page + "Cargar más" | Keeps public access to the content without giving it landing real estate. Linked from the landing **footer** only |
| Student & tutor home (`NewsFeed`) | Up to 6 posts in a horizontal scroll-snap carousel + "Ver todas" → `/noticias` | News matter most to users already inside the product. The carousel keeps a **fixed vertical footprint** on every breakpoint, so the section can't grow unbounded as posts accumulate |
| Landing | *Nothing* | The landing is a conversion surface; a news block interrupted the "what we do / who we are" narrative and added a competing exit point |

Rendering pieces: `NewsCard` + `NewsReaderModal` (shared by both surfaces) live in `src/app/components/NewsFeed/`. Posts without an image get a branded placeholder header so cards stay a uniform height.

### Admin — Instagram posts (`requireAdminUser`)

Library of Instagram pieces generated **locally** with the `content-creator` tool (`~/Documents/Calico/content-creator`) and published through the content-creator API below (`npm run publish`). The admin page reads, deletes and sets the agenda — no rendering stack ships with the app. Posts are backed by **S3** (`src/lib/repositories/marketing-post.repository.js` wraps `src/lib/s3.js`); the agenda of each post (creation date, planned publication date, "already on Instagram") comes from its `marketing_pieces` row, read in one query for the whole list. A database failure only drops the agenda: the S3 posts still list.

| Route | Method | Description |
|---|---|---|
| `/api/admin/posts` | GET | Complete posts (folders with a valid `manifest.json`), newest first, with a presigned cover URL (1 h) |
| `/api/admin/posts/[slug]` | GET/DELETE | Detail: caption + presigned preview URL per file / delete every object of the post. Audit-logged (`MARKETING_POST_DELETE`). A post used as event material → 409 `POST_IN_USE`, naming the events |
| `/api/admin/posts/[slug]/files/[name]` | GET | Authenticated proxy streaming one PNG, a presentation's PDF or a video reel's MP4 (`private, no-store`, `Content-Type` by extension). Only names listed in the manifest are served. Exists so the page gets same-origin blobs for `navigator.share` ("Guardar en el celular") without a bucket CORS policy |
| `/api/admin/posts/[slug]/agenda` | PUT | `{ plannedFor?: 'YYYY-MM-DD'\|null, instagram?: boolean, instagramDate?: 'YYYY-MM-DD' }`: planned publication date and "already on Instagram" (posting is manual; the admin only confirms it). Writes the piece's columns **and** its `meta` and bumps `version`, so the tool downloads the change. 404 without a piece, 409 if the piece changed meanwhile. Audit-logged (`MARKETING_POST_AGENDA`) |

UI: `/home/admin/marketing` → Redes sociales (one row per post: name, kind, creation date, planned publication date and an "En Instagram" badge; no images, the rows come from `marketing_pieces` with a single S3 listing) and `/home/admin/posts/[slug]` (slides in order, share/download all/per slide, copy caption, the agenda card with the date input and the Instagram checkbox, delete). The caption, the cover alt text (`coverAlt`) and a reel's shooting script (`script`) are separate cards with their own copy button, so "copy caption" copies only what goes to Instagram. For a `presentacion` the slide PNGs are previews only and the page shares/downloads the single PDF. For a `video` reel the page plays the MP4 from its presigned URL (seekable, no proxy) and shares/downloads the MP4 plus the cover PNG. Files are pre-fetched as `File`s on load so `navigator.share` runs inside the tap (Safari drops user activation after an awaited request).

### Content-creator API (`requireContentCreator`, personal token)

Shared storage for the pieces and the plan de contenido of the local `content-creator` tool, so the team no longer shares them through git. Auth is a **personal token** (`Authorization: Bearer cct_…`), not the web session:
- Table `content_creator_tokens` stores only the SHA-256 of each token.
- Each token belongs to an ADMIN user. Role and `isActive` are re-read on every request, so demoting or disabling the user kills the token.
- The token opens only `/api/content-creator/*`. Rate limit: 120 req/min per token. `lastUsedAt` is written at most once a minute.
- Tokens are managed with `node --env-file=.env prisma/content-token.mjs crear <email> "<label>" | listar | revocar <id>`. `crear` prints the token once.

Data:
- `marketing_pieces` (Prisma `MarketingPiece`): slug, title, type (`publicacion|historia|reel|reel-editado|presentacion`, a plain string column: no migration to add one), style, caption, `meta` (brief + history JSON), `files` (source file list with size and sha256), created/updated/published by, and `version`. Agenda columns: `plan_entry_key` (soft link to the plan entry the piece came from), `planned_for` (DATE), `instagram_published_at` (DATE) and `instagram_published_by_id`. Every save copies them from `meta.planId`, `meta.fechaPublicacion` and `meta.publicadaInstagramEn` (validated as `YYYY-MM-DD`); whoever marked it on Instagram is kept while the date stays the same.
- `marketing_plans` (Prisma `MarketingPlan`): one season of the plan de contenido — `key` (e.g. `2026-2`; `current` is reserved), title, `starts_on`/`ends_on` (DATE), `settings` (JSON the tool needs to draw it: semester weeks, phases, holidays), `version`.
- `marketing_plan_entries` (Prisma `MarketingPlanEntry`): one row per entry — `key` (unique across all plans: it becomes the slug of the piece born from it), `date` (DATE), `format` (`reel-fundadores|reel-digital|carrusel|post-unico|historias|historia-sola|grabacion|perfil`), title, `brief` (JSON that pre-fills the tool's form; known fields validated, unknown ones pass through), `details` (JSON: idea, hook, style, needed material, questions of a recording…), `skipped`, `version`. Deleting a plan cascades to its entries; deleting an entry never touches a piece.
- Source files live in S3 `calico-posts` under `marketing-pieces/{slug}/src/{index.html|img/*}`. An edited reel (`reel-editado`) also stores `video/fuente/*.mp4` (the 1080p copies the tool makes, never the phone originals; up to 1 GB each) and `video/{edicion,transcripcion,caras}.json` + `video/composicion.html`, so the edit can be reopened on another PC. Images and text files are capped at 15 MB.
- Services: `marketing-piece.service.js`, `marketing-plan.service.js`. Repositories: `marketing-piece.repository.js`, `marketing-plan.repository.js`. Calendar days: `src/lib/utils/calendar-date.js`. Route wrapper: `src/lib/http/content-creator-route.js`.

| Route | Method | Description |
|---|---|---|
| `/api/content-creator/me` | GET | Token owner (the tool uses it to check its setup) and `capabilities` (`['video', 'plan']`): the tool only syncs video files, and only reads and edits the plan, on an API that announces them |
| `/api/content-creator/pieces` | GET | Every piece, most recently edited first, with its agenda (`planEntryKey`, `plannedFor`, `instagramPublishedAt`, `instagramPublishedBy`) |
| `/api/content-creator/pieces/[slug]` | GET/PUT/DELETE | GET: piece + presigned GET per source file (1 h).<br>PUT: create (`baseVersion: 0`) or update with an optimistic lock on `version`; 409 `CONFLICT` + `currentVersion` if someone saved first. Every listed file must already be in S3 with the declared size; unlisted source files are deleted.<br>DELETE: removes the source (row + S3), not the published post. Create/delete audit-logged |
| `/api/content-creator/pieces/[slug]/uploads` | POST | `{ files: [{ path, size }] }` → presigned PUT URLs (15 min, 1 h for `.mp4`; size signed) for source files |
| `/api/content-creator/pieces/[slug]/publish/uploads` | POST | `{ files: [{ name, size }] }` → presigned PUT URLs for the exported PNGs/PDF (30 MB) or MP4 (300 MB, Instagram's API limit) under `marketing-posts/{slug}/` |
| `/api/content-creator/pieces/[slug]/publish` | POST | `{ manifest, sizes }`: validates the manifest with the admin schema, checks the files, deletes leftovers of an older publish and writes `manifest.json` last. Audit-logged (`MARKETING_POST_PUBLISH`) |
| `/api/content-creator/plans` | GET | Every plan (header only), newest first |
| `/api/content-creator/plans/current` | GET | The plan running today (or the next one; otherwise the most recent) with all its entries. 404 when there is no plan |
| `/api/content-creator/plans/[key]` | GET/PUT | GET: the plan with its entries.<br>PUT: create the plan **with all its entries** (`baseVersion: 0` + `entries`, the import of a season; 400 if an entry key already exists) or update its header (title, dates, settings) with an optimistic lock; `entries` are refused on update. Create audit-logged (`MARKETING_PLAN_CREATE`) |
| `/api/content-creator/plans/[key]/entries/[entryKey]` | PUT/DELETE | PUT: create (`baseVersion: 0`) or **replace** an entry (send every field) with an optimistic lock on its own `version`; 409 + `currentVersion` if someone changed it first.<br>DELETE: remove the entry (the piece born from it stays). Audit-logged (`MARKETING_PLAN_ENTRY_DELETE`) |

Uploads go straight to S3 with presigned URLs, so the Vercel body limit does not apply and the tool never holds AWS or DB credentials.

**Local development:** `S3_ENDPOINT` (optional, dev only) points `src/lib/s3.js` at an S3-compatible server such as MinIO, with path-style addressing.

### Integrations API (`requireIntegrationKey`, read-only)

Read-only data for other applications. Guide for whoever connects one: [../api/integraciones.md](../api/integraciones.md).
- Auth: `Authorization: Bearer cik_…`. The key opens only `/api/integrations/*`; every other guard rejects it, and this API rejects user sessions. It is read from the DB on every call, so a revoked key stops on its next request.
- Scopes: `sessions:read`, `events:read`, `courses:read`, `metrics:read` (`src/shared/integrations/scopes.js`). There is no scope for contacts, payments, finances or writes.
- Responses are built field by field in `integration-data.service.js`. **A new field is only exposed when it is listed there.** Never return emails, phones, `llave`, students' identities, Meet/WhatsApp links or free text.
- Limits: 60 req/min per key and 120 req/min per IP (in memory, per instance). Wrapper: `src/lib/http/integration-route.js`.

| Route | Method | Description |
|---|---|---|
| `/api/integrations/v1/me` | GET | Name and scopes of the key |
| `/api/integrations/v1/sessions` | GET | Tutoring sessions; `status`, `from`, `to`, `upcoming`, `limit`, `offset` |
| `/api/integrations/v1/events` | GET | Events with registration counts; `filter` |
| `/api/integrations/v1/courses` | GET | Course catalogue; `search`, `limit`, `offset` |
| `/api/integrations/v1/metrics` | GET | Activity of a period (no money); `from`, `to` (exclusive), `bucket` |
| `/api/admin/integrations/keys` | GET/POST | (`requireAdminUser`) List keys / create one: the response carries `secret`, once. Audit-logged (`INTEGRATION_KEY_CREATE`) |
| `/api/admin/integrations/keys/[id]/revoke` | POST | (`requireAdminUser`) Revoke for good. Audit-logged (`INTEGRATION_KEY_REVOKE`) |
| `/api/admin/integrations/keys/[id]/requests` | GET | (`requireAdminUser`) Last 50 requests of a key |

UI: `/home/admin/audit?tab=integrations`.

### Admin — Legacy (`requireAdmin` / `x-admin-secret`)

| Route | Method | Description |
|---|---|---|
| `/api/admin/course-prices` | GET/POST | List or upsert course base prices |
| `/api/admin/course-prices/[courseId]` | DELETE | Remove course price |
| `/api/admin/tutor-courses` | GET/POST | Manage tutor↔course assignments |
| `/api/admin/tutor-courses/[tutorId]/[courseId]` | PUT/DELETE | Update/remove a single tutor↔course |

### Users & Schedules

| Route | Method | Description |
|---|---|---|
| `/api/users/[id]` | GET/PUT | User profile |
| `/api/users/me/profile-picture` | PATCH/DELETE | Confirm a freshly-uploaded avatar / remove current avatar |
| `/api/users/me/profile-picture/presigned-url` | POST | Get presigned PUT URL for avatar upload |
| `/api/users/me/university-email` | GET/POST/DELETE | Caller's university email: status · `{ email }` sends the verification link (only domains in `src/shared/universities/universities.js`; `DOMAIN_NOT_ALLOWED` 400, `EMAIL_TAKEN`/`ALREADY_VERIFIED` 409, `COOLDOWN` 429) · remove email and badge |
| `/api/users/[id]/reviews` | GET | Reviews received by user |
| `/api/users/[id]/reviews/stats` | GET | Avg score + count |
| `/api/users/tutors` | GET | List tutors **visible to students**: approved + active + profile photo (since 2026-12-22) + at least `MIN_LISTING_HOURS` (3) free hours in the next 7 days (`listingCandidateWhere` pre-filter in DB, then `tutor-listing.service.filterListedTutors`; `limit` applies after filtering). A tutor without a photo, with no schedule, or under the minimum, is not returned. Public (no login): `findAllTutors`/`findTutorsByCourse` use an explicit `LISTED_TUTOR_SELECT` whitelist (name, photo, bio, ratings, offered courses, `verifiedUniversity`) — never the whole row (until 2026-11-21 it leaked email, phone, `llave` and earnings) |
| `/api/tutors/[id]` | GET | Single tutor public profile. `subjects[].price` is what this tutor charges per hour; `subjects[].complexity` is the course's difficulty |
| `/api/tutors/[id]/reviews` | GET | Reviews a tutor received, by page. `courseId`, and `from` / `to` (Bogotá days `YYYY-MM-DD` the student rated on, `to` exclusive; 400 `INVALID_DATE`) narrow the list, `pagination.total` and `average` (every match, null without one) |
| `/api/schedules/me` | GET/PUT | My schedule preferences. `maxSessionMinutes` (60 / 90 / 120, default 120) = longest session the tutor accepts; `acceptsPackages` (boolean) = agrees with the discount of the hours packages; `maxHoursPerDay` (1–12, column `max_sessions_per_day`) = max **hours** of tutoring per day; `maxGroupSize` (1–6, default 6) = people accepted per session, 1 = no group sessions (also exposed as `maxGroupSize` in the public `GET /api/tutors/[id]`) |
| `/api/courses` | GET | All courses, each with `availableTutorCount` (listed tutors) and `priceFrom` (the lowest price per hour among them, `null` without any). `?tutorId=` → only that tutor's approved courses, public fields |
| `/api/courses/[id]` | GET | Single course |
| `/api/courses/[id]/availability` | GET | **Course calendar** (public; plan F8.6, `course-availability.service.js`): every start in the next 60 days at which some visible tutor of the course can teach it, with who and for how long — `{ tutors: [{ id, name, profilePictureUrl, rating, reviewCount, overallRating, overallReviewCount, bio, pricePerHour, acceptsPackages }], slots: [{ startTimestamp, options: [{ tutorId, durations }] }] }`. `rating`/`reviewCount` are for that course and `overallRating`/`overallReviewCount` for all; tutors with reviews in the course first, then those with reviews elsewhere, then new ones, each group by rating weighted by its number of reviews, and each start's options follow that order. Same rules as create-intent's pre-charge check (`buildManualSessionSlots`: published blocks, buffer, `maxHoursPerDay`, plus each tutor's `maxSessionMinutes`), and the 6 h notice `STUDENT_BOOKING_NOTICE_MINUTES` (the charge itself does not enforce the notice yet). The logged-in caller is left out. A fixed number of queries whatever the number of tutors (max 50): the listing rule and ratings, then blocks, schedules and sessions in bulk. `Cache-Control: private, no-store` |
| `/api/landing/stats` | GET | Real figures of the landing: `{ tutors, sessions, rating, reviews }`. `sessions` = tutoring sessions that already happened (`heldSession` + `countedSession`); `rating` is never rounded up. Cached 1 h. |
| `/api/landing/example` | GET | One real hour that can be booked, or `null` (public, read-only, `landing-example.service.js`): `{ course: { id, name, code, career }, tutor: { firstName, photoUrl, rating, reviewCount }, startTimestamp, durationMinutes, price }`. It reads the joint availability of up to three courses, those with more visible tutors; nothing else of the tutor goes out. Cached 15 min |
| `/api/majors` | GET | All careers + their department |
| `/api/majors/[id]` | GET | Single career |

### Google Calendar (`/api/calendar/`, `/api/calico-calendar/`)

Two separate auth mechanisms serve different purposes.

**1. Tutor personal OAuth** (`/api/calendar/`)

| Route | Method | Description |
|---|---|---|
| `/api/calendar/auth-url` | GET | ✓ auth. Generate the OAuth URL. `state` is a 10-min JWT `{ sub, nonce, purpose: 'calendar_oauth' }` signed with `JWT_SECRET` (`src/lib/auth/oauth-state.js`); the nonce also goes in the HttpOnly cookie `calendar_oauth_state` (path `/api/calendar/callback`) |
| `/api/calendar/callback` | GET | Public (Google redirects here). Verifies the state signature + nonce cookie, exchanges the code, persists the tokens **encrypted in `google_calendar_credentials`** for the `sub` named in the state, clears the legacy token cookies and redirects to `/tutor/disponibilidad?calendar_connected=true` |
| `/api/calendar/check-connection` | GET | Returns `{ connected, status, refreshed, connectedAt }` with `status ∈ connected \| not_connected \| reauth_required \| encryption_unavailable`. Only calls Google when the stored access token expired |
| `/api/calendar/disconnect` | POST | Revoke the refresh token at Google (best-effort), delete the credential row, reset schedule sync state (`calendar_connected_at = NULL`, mode `busy` → `busy_paused`, back to `busy` with the first good sync after reconnecting) and delete every `calendar_sync` availability row of the tutor (returns `removedSyncedBlocks`) |
| `/api/calendar/list` | GET | List all calendars on the tutor's account |
| `/api/calendar/events` | GET | List events from a specific calendar |
| `/api/calendar/create-event` | POST | Create event on the tutor's calendar |
| `/api/calendar/delete-event` | DELETE | Delete event from tutor's calendar |
| `/api/calendar/diagnostics` | GET | Disabled — returns 404 (same as `/api/calendar/auth` and `/api/calendar/exchange-token`) |
| `/api/calendar/sync-settings` | PUT | ✓ tutor. Save the calendar window: `calendarIds` (1–10 → `schedules.calendarSyncIds`, the first also in `calendarSyncId`), `mode` (`available`: events = free slots; `busy`: events are subtracted from the manual base blocks) and `workingHours` (`days`, `startTime`, `endTime`), required in `busy` without weekly manual blocks and ignored otherwise. 400 `WORKING_HOURS_REQUIRED` / `INVALID_WORKING_HOURS` |
| `/api/availabilities/sync-from-calendar` | POST | ✓ tutor | Read the selected calendars (fallback: `disponibilidad`, then primary) in the tutor's timezone and bulk-replace the `calendar_sync` blocks; manual blocks untouched. 502 `CALENDAR_READ_FAILED` (nothing changes) if one cannot be read |

Scopes requested: `calendar.events` (create/update/delete) + `calendar.readonly` (list calendars and events).

**Token storage (since 2026-10-20): table `google_calendar_credentials`**, one row per tutor,
`refresh_token_encrypted` / `access_token_encrypted` sealed with AES-256-GCM
(`src/lib/security/secret-box.js`, key `CALENDAR_TOKEN_ENCRYPTION_KEY`, 32 bytes base64/hex).
Routes never touch tokens: they call `calendarCredentialService.getAccessToken(auth.sub)`
(`src/lib/services/calendar-credential.service.js`), which returns a live access token, refreshing
it with the refresh token and persisting the result when it expired. A Google `invalid_grant`
marks the row `revoked_at` and surfaces as `CalendarAuthError('CALENDAR_REAUTH_REQUIRED')`.
`src/lib/http/calendar-errors.js` maps those errors to HTTP: `CALENDAR_NOT_CONNECTED` → 400,
`CALENDAR_REAUTH_REQUIRED` → 401, `CALENDAR_ENCRYPTION_UNAVAILABLE` → 503.

Before this the tokens lived only in two HttpOnly cookies (30-day refresh cookie, one browser),
so tutors silently "disconnected" after a month or on another device. `calendar-callback` and
`disconnect` still clear those legacy cookies (`src/lib/http/legacy-calendar-cookies.js`);
delete that helper once 30 days have passed since the deploy.

Google API wrapper: `src/lib/services/calendar.service.js` (`getAuthUrl`, `exchangeCodeForTokens`,
`refreshAccessToken`, `revokeToken`, calendar/event calls).

**2. Calico service account** (`/api/calico-calendar/`)

| Route | Method | Description |
|---|---|---|
| `/api/calico-calendar/status` | GET | Verify the admin token is live (`verifyConnection()`) |

Auth: `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` + `GOOGLE_ADMIN_REFRESH_TOKEN`. The googleapis client auto-refreshes the short-lived access token from the refresh token on every call.

Service: `src/lib/services/calico-calendar.service.js`. Singleton — initialized on module import; `auth` is module-level cached.

**Session event spec** (created by the Calico account when the tutor confirms):
- `summary`: set by booking flow (course name)
- `description`: tutor name, student name, context note
- `attendees`: tutor email (`responseStatus: accepted`) + student `meetEmail`
- `conferenceData`: `hangoutsMeet` with `accessType: ANYONE` — Meet link auto-generated; falls back to event-without-Meet if Meet creation fails
- `reminders`: popup 30 min before
- `guestsCanModify: false`, `guestsCanSeeOtherGuests: true`
- `sendUpdates: 'none'` — Calendar API does not send invites; Brevo handles notifications
- Timezone: `America/Bogota`

On cancel: `events.patch` sets `status: 'cancelled'` and prepends `[CANCELADA]` to summary. Full `events.delete` is also available but not called in the standard cancel flow.

**Env vars:**
```
GOOGLE_CLIENT_ID          # Shared by both integrations
GOOGLE_CLIENT_SECRET      # Shared by both integrations
GOOGLE_REDIRECT_URI       # Tutor OAuth callback URL
CALENDAR_TOKEN_ENCRYPTION_KEY # 32-byte key (base64/hex) that seals tutor OAuth tokens at rest
GOOGLE_ADMIN_REFRESH_TOKEN # Service account long-lived token
CALICO_CALENDAR_ID        # ID of Calico's central calendar
GDRIVE_PAYMENT_FOLDER_ID  # Google Drive folder for payment receipts
```

---

## Environment Variables

```bash
# Database
DATABASE_URL=postgresql://user:password@host:5432/calico
# Pool pg directo (sin Accelerate). Opcionales; valores por defecto mostrados.
PG_POOL_MAX=2            # conexiones por instancia (subir solo con RDS Proxy)
PG_POOL_IDLE_MS=60000    # cuánto vive una conexión ociosa. En Vercel Fluid la
                         # instancia se reutiliza entre requests: un idle corto
                         # obligaba a un handshake TLS (CPU) en casi cada request.
                         # `attachDatabasePool` cierra las ociosas antes de suspender.
# Sin Accelerate desde 2026-11-22 (cuota agotada; Prisma lo retira el 2026-12-01):
# producción usa este pool directo. Red de seguridad en el RDS, a nivel de base
# (ALTER DATABASE postgres SET ...): idle_in_transaction_session_timeout=1min e
# idle_session_timeout=10min, para que las conexiones huérfanas de instancias
# congeladas no acaparen los 79 slots. Si las conexiones se acercan al límite,
# el siguiente paso es RDS Proxy (DATABASE_URL al proxy + subir PG_POOL_MAX).

# JWT
JWT_SECRET=<64+ char random secret>
JWT_EXPIRATION=7d   # also the Max-Age of the HttpOnly session cookie (jwt.js tokenMaxAgeSeconds)

# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# AWS S3
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_REGION=us-east-1
AWS_S3_BUCKET=calico-uploads
AWS_S3_POSTS_BUCKET=calico-posts   # Admin → Posts (dedicated private bucket; falls back to AWS_S3_BUCKET)

# Claude API (Admin → Eventos → Crear anuncio). Claude Console key, billed apart from any
# Claude subscription; set a spend limit in the Console. Unset = the editor works, texts by hand.
ANTHROPIC_API_KEY=
# ANTHROPIC_ANNOUNCEMENT_MODEL=claude-opus-5-5   # optional override (e.g. claude-sonnet-5-5)

# Brevo (email)
BREVO_API_KEY=
BREVO_SENDER_EMAIL=
BREVO_SENDER_NAME=Calico Tutorias

# Google Calendar / OAuth
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
CALENDAR_TOKEN_ENCRYPTION_KEY=   # openssl rand -base64 32 — without it tutor calendar routes answer 503
GOOGLE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_ADMIN_REFRESH_TOKEN=
CALICO_CALENDAR_ID=
GDRIVE_PAYMENT_FOLDER_ID=

# Events: Meet auto-creation reuses the central-calendar vars above (CALICO_CALENDAR_ID,
# GOOGLE_ADMIN_REFRESH_TOKEN, GOOGLE_CLIENT_ID/SECRET); without them publishing an autoMeet
# event fails with CALENDAR_ERROR. Cover images use the AWS_* vars (prefix event-images/).
# Tests only: INTEGRATION_DATABASE_URL (local hosts only)

# Wompi (payments)
WOMPI_PUBLIC_KEY=
WOMPI_PRIVATE_KEY=
WOMPI_INTEGRITY_SECRET=

# Admin (x-admin-secret header: legacy /api/admin/* and the /api/jobs/* schedulers — required in production)
ADMIN_SECRET=

# Not set in the monolith. Back-Calico fixes it to `true` in its next.config.mjs:
# /api/admin/* then accepts only the panel session (cookie calico_admin_token),
# never the public-site one. See "Admin — Panel sign-in".
# ADMIN_SESSION_ONLY=

# Vercel Cron (vercel.json): Vercel sends it as `Authorization: Bearer <CRON_SECRET>`.
# GET /api/cron/complete-sessions runs daily at 11:00 UTC (06:00 Bogotá) and completes
# the Accepted sessions that ended over an hour ago, and tells the admins about the repasos
# that start within 48 h with fewer than 11 students. GET /api/cron/sync-calendars runs daily
# at 10:00 UTC (05:00 Bogotá) and re-reads the Google calendars of the connected tutors.
# Without it both routes answer 500.
CRON_SECRET=

# Front and admin proxy (optional). When they run as separate deployments and
# forward /api/* here, their proxy sends the visitor IP in `x-calico-client-ip`
# plus this secret in `x-calico-proxy-secret` on the IP-limited routes; the rate
# limiter trusts that IP only if the secret matches. Unset = headers ignored.
# Check what the limiter sees with GET /api/health/client-ip (x-admin-secret).
PROXY_SHARED_SECRET=

# Behind a proxy that is not Vercel (EC2 + nginx/ALB): own proxies that append to
# X-Forwarded-For (default 1), and `true` only if the proxy overwrites X-Real-IP
TRUSTED_PROXY_COUNT=
TRUST_X_REAL_IP=

# Origin of the API for code that runs on the front's server (generateMetadata).
# Unset = NEXT_PUBLIC_APP_URL.
API_ORIGIN=

# Semáforo y visibilidad de tutores (src/shared/config/availability.js).
# Todas opcionales: si faltan se usan los valores mostrados aquí.
MIN_HOURS_THRESHOLD=10        # horas libres mínimas para el estado verde (recomendado)
MIN_LISTING_HOURS=3           # horas libres mínimas para APARECER a los estudiantes
AVAILABILITY_WINDOW_DAYS=7    # tamaño de la ventana móvil desde NOW()
CALENDAR_SYNC_STALE_DAYS=14   # a partir de aquí la sincronización es rancia
AVAILABILITY_REMINDER_COOLDOWN_DAYS=3  # margen entre recordatorios masivos "pon tu horario"
COURSE_RECRUIT_COOLDOWN_DAYS=7         # margen del aviso "pide esta materia" por tutor y materia

# Respuesta del tutor a una tutoría pagada (src/shared/config/tutor-response.js).
# Todas opcionales: si faltan se usan los valores mostrados aquí.
TUTOR_RESPONSE_WINDOW_MINUTES=120      # minutos para confirmar o denegar
REBOOK_REMINDER_MINUTES=20             # recordatorio al estudiante, minutos antes del límite
REBOOK_REMINDER_TOLERANCE_MINUTES=10   # atraso máximo del recordatorio; pasado, no se envía
STUDENT_NOTIFY_START_HOUR=10           # al estudiante se le escribe desde esta hora…
STUDENT_NOTIFY_END_HOUR=22             # …y hasta antes de esta
STUDENT_NOTIFY_TIMEZONE=America/Bogota

# WhatsApp de Calico, solo dígitos con indicativo (src/shared/config/support.js).
# Pública: se fija al compilar. Si falta se usa el número de siempre.
NEXT_PUBLIC_CALICO_WHATSAPP_NUMBER=573102906071
```

---

## Semáforo de disponibilidad de tutores

Un tutor puede publicar su disponibilidad **a mano o sincronizándola desde
Google Calendar, y las dos formas son igual de válidas**. Por eso el semáforo
mide horas, no integraciones: Google Calendar es un detalle de implementación
que viaja aparte como metadato de diagnóstico y **nunca decide el color**.

| Estado | Significado |
|---|---|
| ⚪ `not_configured` | el tutor no tiene ni un solo bloque de disponibilidad |
| 🔴 `none` | tiene bloques, pero 0 h libres en la ventana |
| 🟡 `low` | `0 < h < MIN_HOURS_THRESHOLD` |
| 🟢 `ok` | `h >= MIN_HOURS_THRESHOLD` |

Consumidores:
- `GET /api/admin/tutors` y `GET /api/admin/tutors/:userId` → campo `calendarAvailability` por tutor
- `GET /api/tutor/availability-status` → el propio tutor (aviso + perfil)

```jsonc
{
  "status": "ok",            // ok | low | none | not_configured
  "isListed": true,          // ¿aparece en las búsquedas de estudiantes? (ver abajo)
  "hiddenReasons": [],       // si no aparece, por qué: "photo" y/o "availability"
  "hasPhoto": true,          // tiene foto de perfil (requisito para aparecer, F9.3)
  "minListingHours": 3,
  "hours": 12.5,             // bloques publicados − sesiones Pending/Accepted
  "hasAnyBlocks": true,
  "totalBlocks": 6,
  "sources": ["manual", "calendar_sync"],
  "thresholdHours": 10,
  "windowDays": 7,
  // Metadatos de Google Calendar — informativos, no afectan a `status`
  "calendarConnected": true,
  "staleSync": false,        // última sincronización más vieja que el umbral
  "lastSyncedAt": "2026-08-02T14:03:00.000Z",
  "lastSyncOk": true
}
```

Servicio: `src/lib/services/tutor-availability-status.service.js`. **No llama a
la API de Google**: expande los bloques ya materializados en `availabilities`
(por edición manual o por `syncAvailabilityFromCalendar`), en la zona horaria de
`schedules.timezone`. Hace 6 consultas en bloque (bloques de la ventana /
recuento total por fuente / schedules / sessions / bloques futuros / fotos de
perfil) sea cual sea el número de tutores, así que no hay N+1.

**Visibilidad para estudiantes (`isListed`).** Un tutor solo aparece en
`GET /api/users/tutors` y en la agenda de una materia
(`GET /api/courses/[id]/availability`), y cuenta
en `availableTutorCount` de las materias (tarjetas y flujo «Avísame») si está
aprobado, activo, **tiene foto de perfil** (desde 2026-12-22, plan F9.3: `NULL`,
vacía o solo espacios no cuenta) y tiene **al menos `MIN_LISTING_HOURS` (3 por
defecto, env) horas libres** en la ventana de `AVAILABILITY_WINDOW_DAYS` días. "Libres" son
las mismas horas del semáforo (bloques publicados − sesiones Pending/Accepted).
Como dependen de la zona horaria y de restar sesiones, la regla va en dos pasos
(`src/shared/availability/listing-visibility.js`):

1. `listingCandidateWhere()` — pre-filtro Prisma en BD (aprobado + activo +
   foto no `NULL` ni vacía + al menos un bloque publicado a futuro: semanal, o
   de fecha ≥ hoy; en modo «eventos = ocupado» solo `calendar_sync`). Lo usan
   `findAllTutors` / `findTutorsByCourse` (sin `take`);
   `findListingCandidatesForCourses` repite la regla en SQL
   (`NULLIF(btrim(profile_picture_url), '') IS NOT NULL`).
2. `listingHiddenReasons()` / `deriveIsListed()` — veredicto con la foto
   (`hasProfilePhoto`, que también descarta una URL de solo espacios) y las
   horas libres, calculado en bloque por el semáforo (`isListed`,
   `hiddenReasons`, `hasPhoto`, `minListingHours`) y aplicado por
   `src/lib/services/tutor-listing.service.js` (`filterListedTutors`,
   `countListedTutorsForCourses`). `isHiddenForMissingPhoto` /
   `isHiddenForAvailability` leen los motivos en la UI y en el recordatorio;
   una respuesta vieja sin `hiddenReasons` se trata como falta de horas.

El perfil directo de un tutor no usa esta regla: sigue abriendo aunque no tenga
foto. Cuando un tutor aprobado sube su **primera** foto
(`confirmProfilePicture`), se evalúa el «Avísame» de sus materias igual que al
guardar disponibilidad (`evaluateTutorAvailabilityNotifications`); cambiar una
foto que ya existía no avisa a nadie. Un fallo de esa evaluación se registra y
no tumba la subida.

El panel admin lista a todos los tutores y marca los ocultos con «No visible
para estudiantes» (más «Sin foto» cuando ese es el motivo; el detalle del tutor
dice si falta la foto, las horas o ambas). Es independiente del color del semáforo: `low` con 3–9 h
sigue visible; `none` (0 h) y `not_configured` nunca lo están.

**Recordatorio «pon tu horario».** Desde el panel admin (lista de tutores
activos → botón masivo; detalle del tutor → botón individual) se envía a los
tutores ocultos por falta de horas un correo Brevo (`sendTutorAvailabilityReminder`, plantilla
`TEMPLATE_IDS.TUTOR_AVAILABILITY_REMINDER`, HTML en
`docs/emails/tutor-availability-reminder.html`) más una notificación in-app
de tipo `availability_reminder`, que hace de registro de «último recordatorio»
(`availabilityReminderSentAt` en las respuestas del admin). El envío masivo
omite a quien fue avisado hace menos de `AVAILABILITY_REMINDER_COOLDOWN_DAYS`
(env, por defecto 3). Un tutor oculto **solo** por la foto se omite con
`ONLY_MISSING_PHOTO` (el correo habla de horario y no le serviría); los botones
del panel solo cuentan a quienes les faltan horas. Todo queda en
`admin_audit_log` como `TUTOR_AVAILABILITY_REMINDER`.

**Aviso «pide esta materia» (plan F9.2, desde 2026-12-22).** En admin →
Personas → Reclutamiento, cada materia con estudiantes esperando («Avísame») y
sin tutor visible tiene el botón «Avisar a N tutores» (con confirmación). Lo
atiende `course-recruit.service.sendCourseRecruitInvites` vía
`POST /api/admin/courses/[courseId]/recruit-tutors`:
- **A quién**: una sola regla en SQL (`RECRUIT_ELIGIBLE_SQL` en
  `course-notify.repository`) para el envío (`findRecruitCandidates`) y para el
  conteo del tablero (`countRecruitableTutorsByCourse`): tutor aprobado y
  activo, de la carrera de la materia (`users.career_id` = `courses.career_id`,
  o ya dicta otra materia de esa carrera `Approved`/`Paused`), y sin la materia
  en `tutor_courses` en ningún estado (ni pedida, ni en pausa, ni rechazada).
  Lo de «ya dicta» existe porque, por ejemplo, las materias MATE las dictan
  tutores de otras carreras.
- **Canal**: correo Brevo `TEMPLATE_IDS.TUTOR_COURSE_RECRUIT` (#23, HTML en
  `docs/emails/tutor-course-recruit.html`; si vuelve a `null` la ruta responde
  503) y notificación `course_recruit_invite` con `metadata.courseId`, que solo
  se crea si el correo salió y hace de registro del aviso.
- **Margen**: no se le vuelve a escribir al mismo tutor por la misma materia
  antes de `COURSE_RECRUIT_COOLDOWN_DAYS` (env, por defecto 7); por otra materia
  sí. El tablero cuenta solo a quienes se les puede escribir hoy
  (`recruitableTutors`) y muestra `lastInvitedAt`.
- **Validación en el servidor**: la materia debe seguir con estudiantes
  esperando y sin tutor visible (409 si no). Auditoría `TUTOR_COURSE_RECRUIT`
  con `targetType: 'Course'`.
- **Del lado del tutor**: el enlace del correo y el clic en la campana llevan a
  `/tutor/materias?pedir=<courseId>` (`routes.TUTOR_COURSES_REQUEST`), que abre
  la ventana de pedir con la materia marcada y buscada si el tutor todavía no la
  tiene, y quita el parámetro de la URL. La campana traduce el aviso desde su
  `metadata` (`notifications.tutor.courseRecruitBody_*`).

**Seguimiento de tutores (plan F9.1, desde 2026-12-22).** Reporte de solo
lectura en admin → Personas → Seguimiento (`TutorFollowUpPanel`) para hablar
con el tutor; nada es automático. Regla y periodos en
`src/shared/tutors/follow-up.js` (`FOLLOW_UP_THRESHOLDS`: 5 rechazos, o 3
entre cancelaciones e inasistencias; semestres en hora de Bogotá). Lo calcula
`tutor-follow-up.service.getTutorFollowUp` sobre
`tutor-follow-up.repository` (dos consultas SQL con `countedSession` /
`heldSession` de `metrics-exclusions`):
- **Rechazo**: sesión `Rejected`, fechada por `created_at` (no hay columna de
  fecha de rechazo).
- **Cancelación del tutor**: `Canceled` con `cancelled_by = tutor_id`, fechada
  por `cancelled_at`. La pone `PUT /api/sessions/:id/cancel` cuando cancela el
  tutor, o la cancelación del admin con `requestedBy: 'tutor'`
  (`src/shared/sessions/admin-cancel.js`). No cuentan las de Calico (admin o
  suspensión: `cancelled_by` = admin), los rollbacks de pago (`NULL`) ni las
  materias de prueba.
- **Inasistencias**: filas `Confirmed` con `absent_party = Tutor` de
  `session_no_shows`, fechadas por `session_start`. La cancelación que hace la
  devolución no se cuenta otra vez como cancelación.

UI compartida en `src/app/components/AvailabilityStatus/AvailabilityStatus.jsx`
(`AvailabilityDot`, `AvailabilityBadge`, `AvailabilityLegend`). El punto de
«Inicio» en el menú y la línea con el motivo en el inicio del tutor
(`TutorHome/SetupNotice.jsx`) leen la misma copia, `src/app/hooks/useTutorSetup.js`:
los primeros pasos y `GET /api/availability/status` con sus `hiddenReasons`.
Las escrituras de `AvailabilityService`, y subir o quitar la foto en
`/home/profile`, emiten `availability-updated` en `window` para que el punto, la
línea y el perfil se refresquen sin recargar.

Los tokens OAuth de Google Calendar se guardan cifrados en
`google_calendar_credentials` (ver «Google Calendar» más arriba): la existencia
de la fila sin `revoked_at` es la señal fiable de conexión. Las tres columnas de
`schedules` siguen siendo las que lee el panel admin y describen la actividad
de sincronización:

| Columna | Se escribe en |
|---|---|
| `calendar_connected_at` | `PUT /api/calendar/sync-settings` (y primer sync correcto); se pone a `NULL` en `POST /api/calendar/disconnect` |
| `calendar_last_synced_at` | cada `syncAvailabilityFromCalendar`, con éxito o sin él |
| `calendar_last_sync_ok` | ídem, con el resultado |

---

#### Integration test suite (real Postgres)

`pnpm test:integration` (`jest.integration.config.mjs`, `--runInBand`, files under `src/__integration__/`) covers the event concurrency guarantees (early-bird cap under 20 parallel checkouts, webhook vs confirm-payment, duplicate payments, cancel-vs-fulfil, expired hold overrun, parallel free registration, slot release), the frozen-amount reconciliation, and the `reviews_session_xor_event` CHECK. It targets `INTEGRATION_DATABASE_URL` (default `postgresql://calico:calico@localhost:5433/calico_test`), **refuses any non-local host**, resets the schema with SQL, runs `prisma db push` and applies `prisma/sql/reviews_session_xor_event.sql`. CI runs it on PRs to `dev` against a postgres:16 service. E2E: `pnpm test:e2e` (Playwright, port 3100, local only). See [`../ops/events-rollout-and-testing.md`](../ops/events-rollout-and-testing.md).

## External Services

### Brevo (Email)

REST API v3 (`https://api.sendinblue.com/v3/smtp/email`). Service: `src/lib/services/email.service.js`.

Single source of truth for template IDs is the `TEMPLATE_IDS` constant in that file:

| ID | Template | Trigger |
|---|---|---|
| 2 | Email verification | Registration |
| 3 | Password changed confirmation | Change password |
| 4 | Password reset link | Forgot password |
| 5 | Tutor application — admin notification | Application submitted |
| 7 | Session confirmed | The tutor's receipt after confirming, guests who join a confirmed group, manual sessions |
| — | The tutor's confirmation (**no template**) | `sendTutorConfirmationEmail(recipient, kind, params)`: `request` to the tutor, `confirmed` / `declined` to each student. While `SESSION_TUTOR_REQUEST`, `SESSION_TUTOR_CONFIRMED` and `SESSION_TUTOR_DECLINED` are `null` in `TEMPLATE_IDS`, the HTML of `src/lib/emails/tutor-confirmation.js` is sent. Ready to upload: [`docs/emails/session-tutor-*.html`](../emails/) |
| 8 | New session request / session cancelled (recipient) | Booking created / session canceled |
| 9 | Session cancelled — admin notification | Session canceled |
| 10 | Course request — admin notification | Tutor requests new subject |
| 11 | Tutor application approved | Admin approves tutor ⚠️ template not yet created in Brevo dashboard |
| 12 | Tutor application rejected | Admin rejects tutor ⚠️ template not yet created in Brevo dashboard |
| 13 | Tutor suspended | Admin suspends tutor ⚠️ template not yet created in Brevo dashboard |
| — | Group session invitation (`SESSION_INVITATION`, **no template**) | A guest is invited to a group session (`sendSessionInvitationEmail`). While the ID is `null` the email is sent with the subject + HTML written in `src/lib/emails/session-invitation.js` (Brevo `htmlContent`, no dashboard template needed). To move it to a Brevo template, create it with params `INVITER_NAME`, `COURSE_NAME`, `TUTOR_NAME`, `START_TIME`, `END_TIME`, `INVITATION_LINK` and put its ID in `TEMPLATE_IDS` |
| — | Change of time by agreement (**no template**) | `sendSessionRescheduleEmail(email, kind, params)`: `requested` to whoever must answer, `accepted` / `declined` to whoever proposed. Subject + HTML written in `src/lib/emails/session-reschedule.js` (Brevo `htmlContent`); times in Bogotá time; the link opens `/sessions/<id>/detail` |
| 16 | Tutor availability reminder ("Tu perfil no aparece (tutor)") | Admin sends reminder to tutors hidden from students (`sendTutorAvailabilityReminder`). Reference HTML in [`docs/emails/tutor-availability-reminder.html`](../emails/tutor-availability-reminder.html) — keep it in sync with the dashboard. Params: `TUTOR_NAME`, `AVAILABILITY_LINK`, `FREE_HOURS`, `MIN_LISTING_HOURS`, `THRESHOLD_HOURS`, `WINDOW_DAYS`, `CONTACT_EMAIL`. If the ID is ever unset the admin endpoints answer 503 |
| 23 | Course recruit ("Course Recruit - Tutor : TUTOR_COURSE_RECRUIT", created through the API on 2026-12-22) | Admin → Personas → Reclutamiento → "Avisar a N tutores" (`sendTutorCourseRecruit`, plan F9.2). Reference HTML in [`docs/emails/tutor-course-recruit.html`](../emails/tutor-course-recruit.html), subject in its header comment. Params: `TUTOR_NAME`, `COURSE_NAME`, `COURSE_CODE`, `WAITING`, `REQUEST_LINK` (`/tutor/materias?pedir=<id>`), `CONTACT_EMAIL`. If the ID is ever unset the endpoint answers 503 |
| — | Event emails (4 templates, **IDs not assigned yet**) | `EVENT_REGISTRATION_CONFIRMED` (registration confirmed, with `.ics`), `EVENT_REMINDER` (admin), `EVENT_CANCELED` (admin cancels event), `EVENT_SURVEY_REMINDER` (admin). Reference HTML in `docs/emails/event-*.html`; subject lines in each header comment. Put the IDs in `TEMPLATE_IDS`. While `null`: confirmations are skipped (warning), admin reminders answer 503. Sent via `sendEventEmail`, fire-and-forget under `waitUntil` |

Templates 11/12/13 are referenced in code but missing from the Brevo dashboard — see [../BACKLOG.md](../BACKLOG.md).

### AWS S3 (File Storage)

Service: `src/lib/s3.js`. Presigned URLs for direct browser → S3 uploads.

**Profile pictures flow:**
1. Client compresses to WebP 1024×1024 in Canvas (sharp enough for the full-size picture viewer)
2. `POST /api/users/me/profile-picture/presigned-url` → presigned PUT URL (tagged `status=unconfirmed`)
3. Browser PUTs to S3
4. `PATCH /api/users/me/profile-picture` → verifies with `headObject`, persists public URL in `users.profile_picture_url`, flips tag to `confirmed`, deletes previous picture (only if under `profile-pictures/{userId}/` prefix — never touches external OAuth avatars)

**Google avatars:** the ID token `picture` claim is a 96px thumbnail (`=s96-c`). `verifyGoogleToken` rewrites it to `=s1024-c` via `src/lib/utils/google-picture.js`, the route persists that URL, and then `importExternalProfilePicture` (fire-and-forget) downloads the WebP variant (`-rw`) and copies it under `profile-pictures/{userId}/` so the app never hot-links `lh3.googleusercontent.com` — Google's CDN answers **429** when a list page loads many avatars, which made pictures randomly disappear. Rows still pointing at Google can be migrated with `pnpm db:backfill:google-avatars` (dry run by default; `-- --apply` to write).

**Bucket policy required** for profile pictures (stored as public URLs used as `<img src>`):
```json
{
  "Effect": "Allow",
  "Principal": "*",
  "Action": "s3:GetObject",
  "Resource": "arn:aws:s3:::calico-uploads/profile-pictures/*"
}
```

**Recommended:** S3 Lifecycle rule that deletes objects tagged `status=unconfirmed` after 24h (orphan cleanup for abandoned uploads).

**Marketing posts (admin "Posts"):**
- Bucket: **`calico-posts`** (`AWS_S3_POSTS_BUCKET`), dedicated and private — us-east-1, Block Public Access on, SSE-S3, `BucketOwnerEnforced`. Kept apart from `calico-uploads` so marketing files never mix with user uploads.
- Key layout: `marketing-posts/{slug}/{NN}.png` (+ `marketing-posts/{slug}/presentacion.pdf` for presentations, `marketing-posts/{slug}/reel.mp4` for video reels) + `marketing-posts/{slug}/manifest.json`. The manifest is uploaded **last**, so a folder without it is an incomplete upload and is ignored.
- Manifest (validated with zod in `marketing-post.service.js`): `{ version: 1, slug, title, format: carrusel|post|historia|reel|cuadrado|mixto|presentacion|video, caption, script? (reel shooting script, ≤ 10,000 chars), coverAlt? (alt text of `files[0]`, ≤ 1,000 chars), createdAt?, publishedAt?, files: [{ name, width, height }] (1–60), document?: { name: *.pdf, pages }, video?: { name: *.mp4, width, height, duration ≤ 900 } }`. `document` is required for `presentacion` and rejected for any other format; `video` likewise for `video` (its `files[0]` is the cover). The zod schema is mirrored in content-creator's `scripts/publish.mjs`: change both together. A manifest whose `slug` doesn't match its folder is ignored.
- Objects are **private** (no bucket policy). The app credentials (`calico-s3-backend`) need `s3:ListBucket`, `s3:GetObject`, `s3:DeleteObject` and `s3:PutObject` on `calico-posts`. `PutObject` is needed because the content-creator API signs the upload URLs and writes `manifest.json`.
- Piece sources (content-creator) live in the same bucket under `marketing-pieces/{slug}/src/`. The admin "Posts" page only lists `marketing-posts/`, so they never show up there.
- The content-creator tool holds no AWS keys: every upload goes through presigned URLs from `/api/content-creator/*`.
- **Event announcements** (Admin → Eventos → (event) → Crear anuncio, `event-announcement.service.js`): the single-image post of a repaso (1080×1350, with or without QR), built from the event + one Claude call (`/api/admin/events/[id]/announcement/copy`, structured output, effort `low`) that writes the topics, the "Tipo parcial" line, caption and alt text. The PNG is rendered **in the admin's browser** (`modern-screenshot`, template `eventos/_components/announcement/`, brand fonts and mascot in `public/marca/`) and posted as multipart to `/api/admin/events/[id]/announcement`, which uploads it server-side (no browser→S3 CORS needed), stores the piece in `marketing_pieces` (`meta.origen = 'admin-anuncio'`, source `index.html` + `img/anuncio.png`, so content-creator can open it) and publishes with the same `publishPiece` validation. The QR always points to production (`https://calico-tutorias.com/eventos/{slug}?ref=ig-anuncio`) and is refused for an event that is not Published and listed. The template mirrors content-creator's "infografía" repaso posts: if the brand changes, update both.

**Event study material (`event_materials`):**
- Same bucket (`AWS_S3_BUCKET`), **private** prefix — do not add `event-materials/*` to the public-read bucket policy; every download is a presigned GET.
- Key layout (`src/shared/events/event-materials.js`): `event-materials/{course code in lower case | sin-materia}/{YYYY-MM-DD Bogotá start}_{event slug}/{key-safe name}-{6 hex}.{ext}`. One folder per course, events in date order inside it. The key is fixed at upload time (moving the event date later does not move old files).
- Upload: presign (tag `status=unconfirmed`) → browser PUT → register (tag → `confirmed`), like the cover images. The lifecycle rule for `status=unconfirmed` cleans abandoned uploads.

**Session study material (`session_materials`):**
- Same bucket (`AWS_S3_BUCKET`), **private** prefix: do not add `session-materials/*` to the public-read bucket policy. Every download is a presigned GET.
- Key layout: `session-materials/{sessionId}/{key-safe name}-{6 hex}.{ext}`, generated by the server.
- Upload: presign (tag `status=unconfirmed`) → browser PUT → register (tag → `confirmed`, awaited, because the lifecycle rule would delete an object left unconfirmed).

**Manual session payment proofs (`payments.proof_s3_key`):**
- Same bucket (`AWS_S3_BUCKET`), **private** prefix: do not add `manual-payment-proofs/*` to the public-read bucket policy. They are viewed with a presigned GET, admin only.
- Key layout (`src/shared/payments/manual-payment-proof.js`): `manual-payment-proofs/{sessionId}/{12 hex}.{png|jpg|webp}`, generated by the server.
- Upload: presign (tag `status=unconfirmed`) → browser PUT → register (tag → `confirmed`, awaited, because the lifecycle rule would delete an object left unconfirmed).

**University grades of tutor applications (`tutor_applications.grades_s3_key`):**
- Same bucket (`AWS_S3_BUCKET`), **private** prefix: do not add `tutor-grades/*` to the public-read bucket policy. Personal data: only an admin opens them, with a presigned GET.
- Key layout (`src/shared/tutors/interview.js`): `tutor-grades/{userId}/{24 hex}.{pdf|jpg|png}`, generated by the server.
- Upload: presign (tag `status=unconfirmed`) → browser PUT → the application names the key, which must be the caller's own (tag → `confirmed`).

**Session attachments flow:**
- S3 key layout: `session-attachments/{userId}/{subject-slug}/{YYYY-MM}/{batchId}/{filename}` (`src/lib/attachments/attachment-key.js`). Booking or registering a file whose key carries someone else's id → `400` (`ATTACHMENT_INVALID` when booking)
- Two upload entry points share the same layout: booking flow uses subject-scoped URLs; history flow uses session-scoped URLs
- Both register files via `/api/sessions/[id]/attachments/register`
- Client upload goes through `useFileUpload` hook — `uploadFiles()` returns fresh metadata; **do not read `uploadedFiles` right after awaiting an upload** (stale-closure trap)

### Wompi (Payments)

Colombian payments processor. Service: `src/lib/services/wompi.service.js`.

**Flow:**
1. Student calls `/api/payments/create-intent` → server computes price → returns Wompi reference
2. Frontend renders Wompi widget with the returned reference and server-signed `amountInCents`
3. Student completes payment in widget
4. Wompi calls `/api/payments/webhook` → HMAC verified against `WOMPI_INTEGRITY_SECRET` → updates payment + session status + triggers notifications

**Pricing:**
- `src/shared/payments/tutor-price.js` — what a tutor charges per hour: `tutorPriceRange`, `isTutorPriceAllowed`, `tutorPricePerHour`. **Single source of the range.**
- `src/shared/payments/session-amount.js` — `pricePerHour(course, tutorPrice)`, `sessionDurationHours(start, end)`, `computeSessionAmount(...)` — pure functions, safe to import client-side
- `src/lib/payments/pricing.js` — `resolveSessionAmount({ tutorId, courseId, startTimestamp, endTimestamp, groupSize })` — server-side only (loads the course and the tutor's price from the DB; `MISSING_TUTOR` without a tutor)
- `src/shared/payments/fees.js` — commission split + break-even math. **Single source of truth.**

### Google Calendar

Env vars: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `CALENDAR_TOKEN_ENCRYPTION_KEY`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_ADMIN_REFRESH_TOKEN`, `CALICO_CALENDAR_ID`, `GDRIVE_PAYMENT_FOLDER_ID`

**Initial setup after deployment:**
1. Log in as a tutor and click **Continuar con Google** in *Disponibilidad* (the button calls `GET /api/calendar/auth-url` with the JWT and redirects to the returned `authUrl`; the old unauthenticated `/api/calendar/auth` redirect is disabled and returns 404)
2. Login with `calico.tutorias@gmail.com`
3. Grant permissions

**Behavior:**
- On session **accept**: creates Google Calendar event with Meet link, invites both parties
- On session **cancel**: deletes the calendar event
- On availability sync: reads events from the tutor's `disponibilidad` calendar (read-only, 60-day window)

---

## File Structure Reference

```
src/
├── app/
│   ├── api/              — API Route Handlers (server)
│   ├── components/       — React components (client)
│   ├── services/core/    — Frontend service singletons (client)
│   ├── hooks/            — React hooks (client)
│   ├── context/          — React context providers (client)
│   └── styles/           — design-tokens.css, globals.css
│
└── lib/
    ├── auth/             — guards.js, middleware.js, rateLimit.js
    ├── services/         — Business logic services (server)
    ├── repositories/     — Prisma query wrappers (server)
    ├── payments/         — fees.js, pricing.js, session-amount.js
    ├── i18n/             — I18nProvider, locales/es.json, locales/en.json
    ├── s3.js             — AWS S3 client
    └── prisma.js         — Prisma singleton
```
