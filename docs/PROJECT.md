# Calico Monitorias — Project Overview

> For architecture patterns and coding conventions see [PATTERNS.md](PATTERNS.md).
> For the full technical reference see [specs/technical.md](specs/technical.md).

## What is Calico?

Calico is a peer-tutoring marketplace for Colombian university students. Students find approved peer tutors by course, book sessions, and pay through the platform. Tutors manage their availability via Google Calendar, confirm or decline every paid session, and receive 80% of each session's price (85% before 2027-1). Calico handles moderation, pricing, and payments.

## Users

| Role | Description |
|---|---|
| **Student** | Searches tutors by course or name, books and pays for sessions, rates tutors |
| **Tutor** | Approved peer tutor — manages availability, accepts/cancels sessions, receives payouts to Bre-B |
| **Admin** | Moderates tutor applications, manages course prices, views platform analytics |

## Core Flows

### Student
1. Register → verify email → login
2. Search tutors by course or name
3. Pick a time slot from tutor's available blocks
4. Pay via Wompi → session created in `Pending` state
5. Tutor accepts → Google Meet link auto-created and emailed to both parties
6. Attend session → rate tutor once session is marked `Completed`

### Tutor
1. Register as student → fill application (motivation + subjects + Bre-B key)
2. Calico reviews → approves or rejects **per subject** (granular)
3. Set weekly availability blocks (or sync Google Calendar `disponibilidad` calendar). **Tutors are only shown to students once they have ≥ 3 free hours in the next 7 days**; until then a dot on "Inicio" and a line on that page tell them why they are hidden
4. Receive session requests → accept or cancel (must cancel ≥6h before session)
5. Mark session complete → student and tutor rate each other
6. Receive 80% of session price to Bre-B key

### Admin
1. Review pending tutor applications → approve/reject individual subjects
2. Suspend or reinstate active tutors
3. Remind hidden tutors (under the 3-hour minimum) to publish their schedule — email + in-app notification, in bulk or one by one
4. Manage the recommended price of each course
5. View platform analytics: sessions, revenue, retention cohorts, per-course profitability
6. Search user directory
7. All mutations are recorded in an immutable `admin_audit_log`

## Pricing Model

Calico sets a recommended price per course; each tutor may set their own within a range.

- Each course has a **recommended price per hour** (`Course.basePrice`), and it is what every tutor charges by default
- Each tutor can change theirs per course on `/tutor/materias`, from **10 % below to 25 % above** the recommended price (45 000 → 40 500 to 56 250). It does not depend on the course level. Stored in `tutor_courses.price_per_hour`; empty = the recommended price. Rule: `src/shared/payments/tutor-price.js`
- If Calico changes the recommended price and a tutor's own price falls outside the new range, the nearest limit is charged; what the tutor saved is not changed
- Session price = `price/hour × session duration in hours`
- **Group sessions:** up to 6 people counting who books (each tutor can lower it). Each extra person adds **10 % of the tutor's price per hour**, per hour (45 000/h, 3 people, 1 h → 2 × 4 500). One student pays every seat and invites the rest by email; guests join for free. The surcharge is part of the session price; half of it goes to the tutor and half to Calico (5 % / 5 % of the price per hour). Group payments from before 2027-1 keep what they stored: 10 000 COP per person per hour, split 85/15. Details in `docs/specs/functional.md` §2.2.1
- **Split:** 80% to tutor, 20% to Calico since 2027-1 (85/15 before; Wompi fees deducted from the Calico share). Each payment stores the tutor's share when it is created (`payments.tutor_payout_amount`), so a change of rate never moves old payments
- Break-even price where Calico covers Wompi fees: ~$4,945 COP (~$7,032 at 15 %)
- **Discount coupons** (admin-managed, `/home/admin/coupons`): percentage or fixed COP, with validity, usage and per-user limits. Three types by who absorbs the discount — `CALICO` (tutor keeps 80% of the list price, Calico pays the discount), `SHARED` (tutor agreed to take 80% of the discounted amount) or `SPLIT` (half each). A student's **first session** has 10 % off, `SPLIT` (coupon `PRIMERA10`). The charge never drops below 1,500 COP (Wompi minimum), except 100 % courtesy coupons, which book the session for free without Wompi (always absorbed by Calico). Details in `docs/specs/functional.md` §2.7

Single source of truth for the math: `src/shared/payments/fees.js`. Never re-implement `× 0.20` / `× 0.80` inline.

## Tutor Subject Approval

Approval is **granular per subject**, not all-or-nothing:
- Every applicant uploads their university grades and selects subjects; the hardest ones also need a video link explaining a topic
- Admin approves or rejects each subject independently from the admin panel
- Approved subjects appear in `tutor_courses` with `status = Approved`
- Rejected subjects are communicated by Calico directly — no in-app rejection notification
- Existing tutors can request additional subjects later (same flow, labeled "Tutor Existente" in the email to admin)
- A tutor can pause an approved subject (`status = Paused`) and resume it without an admin; students only see `Approved` subjects

## Cancellation Policy

| Scenario | Result |
|---|---|
| Student cancels ≥1h before | 95 % of what they paid is refunded (Bre-B, Nequi, or platform credit). The tutor gets nothing |
| Student cancels <1h before | 45 % of what they paid is refunded. The tutor gets 40 % of the price (before a coupon Calico absorbs) and Calico keeps the rest and pays the Wompi fee |
| After the session starts | Nobody can cancel it: it is a no-show (below) or an admin decision |
| Tutor cancels ≥6h before | Full refund. With less than 6 hours left the tutor cannot cancel and must write to Calico |
| Tutor declines a paid session, or does not answer it in 2 hours | The student books it again with the same payment (same tutor at another time, or another tutor with the same price) or gets a full refund. Details in `docs/specs/functional.md` §2.2.5 |
| Guest of a group session | Cannot cancel it; can leave before it starts (seat freed, nothing to refund). Only the student who booked cancels, for everyone |
| Change of time by agreement | Not a cancellation: the tutor or the student who booked proposes another time and the other one accepts or declines. No notice limit, no refund, same payment. Details in `docs/specs/functional.md` §2.2.2 |
| Tutor no-show (student waits 15 min and reports it) | Once an admin confirms it: full refund, or the session moves to another time at no cost. It counts in the tutor's follow-up. Only with a refund, Calico keeps 30 % instead of 20 % of that tutor's next session, only that one |
| Student no-show (tutor waits 15 min and reports it) | Once an admin confirms it: no refund. Tutor and Calico split in half what is left after the Wompi fee, on the price before a coupon Calico absorbs. In a group, only if nobody came. Details in `docs/specs/functional.md` §2.2.3 |
| Admin cancels from `/home/admin/tutorias` (any time, until the tutor is paid) | Tutor and student notified; a paid session goes to Finanzas → Devoluciones and the student picks the refund method |
| Admin suspends tutor | Their sessions that have not started are canceled like an admin cancellation: students notified, Meet deleted, paid ones go to Finanzas → Devoluciones |

Example on 45,000 COP: with more than an hour left the student gets 42,750 back; with less, 20,250 back, 18,000 for the tutor and 6,750 for Calico. Refunds are transferred by hand from Finanzas → Devoluciones, which shows the exact amount. The rules live in `src/shared/sessions/cancellation.js`; sessions canceled before they existed keep their full refund.

Repeated tutor cancellations affect their rating and platform standing.

## Platform URLs

| Context | URL |
|---|---|
| Production | `calico-tutorias.com` |
| Student portal | `/home` |
| Tutor portal | `/home` (toggle via profile) |
| Admin panel | `/home/admin` |

## Contact & Support

| Channel | Value |
|---|---|
| Email | calico.tutorias@gmail.com |
| WhatsApp | +57 310 2906071 |
| Instagram | @calico.tutorias |

For urgent issues during a live session → WhatsApp. For bugs or feedback → email.
