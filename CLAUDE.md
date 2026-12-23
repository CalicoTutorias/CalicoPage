# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Documentation lives in [docs/](docs/)** — read before touching auth, payments, the schema, or CSS.
> - [docs/PATTERNS.md](docs/PATTERNS.md) — architecture, conventions, auth guards, design system, i18n rules
> - [docs/specs/technical.md](docs/specs/technical.md) — full DB schema, every API route, env vars, external services
> - [docs/specs/functional.md](docs/specs/functional.md) — user flows and business rules
> - [docs/PROJECT.md](docs/PROJECT.md) — product overview, pricing model, cancellation policy
> - [docs/BACKLOG.md](docs/BACKLOG.md) — active tech debt
> - [docs/SEPARACION.md](docs/SEPARACION.md) — **discarded (2026-12-11)**: the planned split into three repos will not happen. Calico stays this single Next.js monolith. Do not sync to Back/Front/Admin-Calico or use `scripts/split/sync.mjs`. Kept only for history.
> - [docs/marketing/BACKLOG-MARKETING.md](docs/marketing/BACKLOG-MARKETING.md) — prioritized code backlog derived from the Phase 1 marketing plan

## Package manager

Use **pnpm** (`pnpm@10.33.4`, pinned in `package.json`). Native deps that must build are allow-listed under `onlyBuiltDependencies` in `pnpm-workspace.yaml` (bcrypt, prisma, esbuild, tailwind oxide…).

## Commands

```bash
pnpm dev              # Dev server on :3000 (Turbopack)
pnpm build            # Production build (raises Node heap to 4 GB — default OOMs)
pnpm start            # Production server (after build)
pnpm lint             # ESLint (next/core-web-vitals)
pnpm test             # Jest single run
pnpm test:watch       # Jest watch mode
pnpm exec jest path/to/file.test.js   # Single test file
pnpm exec jest -t "name of the test"  # Single test by name

# Database (Prisma)
pnpm db:generate      # Regenerate client into src/generated/prisma/
pnpm db:migrate       # prisma migrate dev
pnpm db:push          # push schema without a migration
pnpm db:studio        # Prisma Studio UI
pnpm db:seed          # node prisma/seed.js (departments, careers)
```

Tests use `next/jest` + jsdom; discovery is `**/__tests__/**` and `**/tests/**` (`.js/.jsx`), co-located near source or under `src/__tests__/`. Setup file: `src/setupTests.js`. Note the `customExportConditions: ['node','node-addons']` in `jest.config.mjs` — required so jsdom picks the Node build of server SDKs under pnpm's strict `node_modules`.

## Architecture

Monolithic **Next.js 16 (App Router)**, React 19, Tailwind v4, shadcn/ui (JSX, not TSX), PostgreSQL + Prisma, custom JWT auth. Strict layered data flow — **never skip a layer**:

```
React Component → Frontend Service (src/app/services/core/, class singletons)
  → fetch('/api/...') → API Route (src/app/api/.../route.js)
    → Business Service (src/lib/services/) → Repository (src/lib/repositories/)
      → Prisma singleton (src/lib/prisma.js) → PostgreSQL
```

New domains replicate all four layers — use `notification`, `payment`, `session-attachment`, `tutor-application` as templates.

**Server/client boundary**: anything touching Prisma, repositories, business services, Google APIs, JWT verify, bcrypt, S3, or Brevo is server-only (`src/lib/`, `src/app/api/`). Browser code (`src/app/components|services|hooks|context`) only calls `fetch('/api/...')`; the session rides in the HttpOnly cookie. Pure logic both sides need lives in `src/shared/` (no Next/React/Prisma, imports only from itself); browser code may import from `src/lib` only `@/lib/i18n` and `@/lib/utils` — ESLint enforces both.

**Path alias** `@/` → `src/`. It must be declared in `tsconfig.json` (Turbopack reads it and shadows `jsconfig.json`); `next.config.mjs` also adds a webpack alias. Missing it from `tsconfig.json` breaks every `@/` import under `next dev --turbopack`.

**Domain model note**: careers/majors are NOT an enum — they are the `Department` + `Career` tables (UUID PKs); `User.careerId` is an FK. `Course.careerId` is also an FK to `Career` (`courses.career_id`, `NOT NULL`, indexed) — every course belongs to exactly one career, derived from the first 4 letters of its `code` matching `Career.code` (e.g. `ISIS2211` → career `ISIS`). Admin course creation and course-suggestion approval require an explicit `careerId`; there is no auto-derivation in application code, only in the one-time migration backfill and in `prisma/seed.js`.

## Auth & roles

Custom JWT (bcrypt 10 rounds + jsonwebtoken). Login sets the JWT as the HttpOnly cookie `calico_auth_token` (and also returns it in the body for API clients); the browser relies on the cookie and restores the session through `/api/auth/me`. `src/lib/auth/middleware.js` reads `Authorization: Bearer <token>` first, then the cookie. Registration issues **no JWT** — email must be verified first (`isEmailVerified` is a hard login gate). Guards live in `src/lib/auth/guards.js`:

- `authenticateRequest` — any logged-in user
- `requireTutor` — authenticated AND `isTutorApproved`
- `requireAdminUser` — authenticated AND DB `role = 'ADMIN'` (read **fresh from DB**, not the JWT) + `isActive` + rate limit. **Use this for human admins.**
- `requireAdminSecret` (`x-admin-secret`) — service-to-service only; `requireAdmin` is a deprecated alias.
- `requireCronSecret` (`Authorization: Bearer <CRON_SECRET>`) — Vercel Cron routes, which cannot send custom headers.

Guards return a `NextResponse` on failure → early-return when `result instanceof NextResponse`.

## Non-obvious constraints (read before editing)

- **Server-authoritative pricing** — the Wompi charge is computed server-side (the tutor's price/hour for that course × duration) via `src/lib/payments/pricing.js`; any `amount` in the request body is ignored. `courses.base_price` is only the recommended price: each tutor may charge −10 % to +25 % of it (`tutor_courses.price_per_hour`, null = recommended), so read prices through `src/shared/payments/tutor-price.js`, never `basePrice` alone. The fee/commission split (Calico 20% / tutor 80% since 2027-1, half of a group surcharge to each; Wompi fees) has a single source of truth in `src/shared/payments/fees.js` — never re-implement `× 0.20`/`× 0.80` inline. Each payment stores the tutor's share when it is created (`payments.tutor_payout_amount`): read it back with `tutorOwedFor`, so old payments keep their 85%.
- **Identity from the JWT, never the body/URL** — take `auth.sub` after authenticating; trusting an ID from the request enables IDOR.
- **Never expose** `passwordHash`, `verificationToken`, `resetToken`, `otpCode`, `studentRating` (private) in API responses — repositories sanitize these.
- **Await `params`** in dynamic routes (Next 15+): `const { id } = await params;`.
- **Filter on the server** with Prisma `where` — never fetch all rows then filter in JS.
- **Remote AWS RDS** — the DB is a remote RDS instance. A new Prisma field must be migrated against it (`pnpm exec prisma migrate deploy`) before the regenerated client selects that column, or reads of the table break.
- **Wompi webhook** must verify the event checksum (`verifyEventChecksum`: SHA-256 of the `signature.properties` values + `timestamp` + `WOMPI_EVENTS_SECRET`) before mutating any payment/session.
- **Google Calendar** events are created when a session is **accepted** (not when availability is set) and deleted on **cancel**.

## Design system & i18n (enforced)

- **CSS tokens only** — every color/shadow/radius/spacing/font-size comes from a `var(--token)` defined in `src/app/styles/design-tokens.css`; no hardcoded hex or magic numbers. Tutor zone accent is `--calico-blue-tutor` (#006bb3), *not* Tailwind blue. Use `<Button>` from `src/components/ui/button.jsx` for all buttons — don't author bespoke button CSS. See [docs/PATTERNS.md](docs/PATTERNS.md) for the full token/breakpoint rules.
- **No hardcoded user-facing text** — bilingual ES/EN via `useI18n()` (`src/lib/i18n`). Every key must exist in **both** `src/lib/i18n/locales/es.json` and `en.json` (default locale `es`). Use `t('namespace.key', { var })`; never translate DB data (names, courses, `COP`); format money/dates with `formatCurrency`/`formatDate`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
