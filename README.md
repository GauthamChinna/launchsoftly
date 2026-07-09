# LaunchSoftly

A feature-flag & release-management platform (a LaunchDarkly-style system).

**Design stance:** Ports & Adapters (hexagonal). Features, UI and SDKs depend
only on service-layer *interfaces* — never on a concrete backend. Firestore is
the interim, cost-saving adapter today; the identical ports get a Postgres +
Redis implementation on AWS later, with **zero feature or SDK code changes**.

## Monorepo layout

```
packages/
  types/              Shared domain types + the SDK wire protocol (no infra imports)
  eval-core/          Pure, deterministic flag-evaluation engine (murmur3 bucketing,
                      targeting, segments). The canonical spec every SDK mirrors.
  core/               The SERVICE LAYER:
    ports/            Repository + service interfaces (storage-agnostic)
    domain/           Errors + RBAC
    use-cases/        Features: createFlag, toggleFlag, setTargeting, evaluate
  adapters-firestore/ The ONLY package that imports firebase; implements every port  (todo)
apps/
  dashboard/          Next.js management UI  (todo)
  demo/               Sample app that flips live on toggle  (todo)
services/
  gateway/            Cloud Run: /v1/eval + /v1/stream (SSE). SDKs speak this,
                      never Firestore directly.  (todo)
sdks/
  js/                 Browser + React Native SDK (wire-protocol client)  (todo)
firebase/             Firestore rules + emulator config  (todo)
```

### Why the SDK talks to a gateway, not Firestore

Speaking a stable wire protocol (`/v1/stream`) keeps all four SDK runtimes
(JS, Kotlin, Swift, Dart) ignorant of the backend. Migrating off Firestore is
then a server-only change. It's also cheaper: the gateway holds one server-side
listener and fans out to N clients, instead of N clients each billing reads.

## Status

**Phase 0 — foundation ✅**
- `types` — domain model + wire protocol
- `eval-core` — evaluation engine, 11 tests (pinned murmur3 vectors, sticky
  rollouts, targeting precedence, segments, negation)
- `core` — ports, RBAC, use-cases, 4 tests (create→toggle→evaluate slice,
  rule override, RBAC denial, tenant isolation)

**Phase 1 — live-delivery loop ✅**
- `adapters-firestore` — every port implemented on Firestore, incl. real-time
  `FlagStream` via `onSnapshot`
- `gateway` — Fastify service, `/v1/eval` + `/v1/stream` (SSE), SDK-key auth
- `sdks/js` — isomorphic client, SSE over `fetch`, local evaluation
- `demo` — seeds a flag, starts the gateway, connects the SDK, and shows it
  reflect toggle + targeting changes live against the emulator
- Firestore emulator config + tenant-isolation security rules

**Phase 2 — management dashboard ✅**
- `dashboard` (Next.js App Router) wired to the same service layer via the
  Firestore adapter through server actions
- Mandatory dark + light theming via design tokens (no hardcoded colors), no
  flash on load
- Flags list with live optimistic toggle, create-flag dialog, flag detail with
  variations + a targeting-rule editor (clauses, per-rule serve, default/off
  variation), environment switcher, audit-log view, empty + skeleton states
- Verified end-to-end in-browser: create → toggle → targeting → audit, in both
  themes

**Phase 3 — real authentication ✅**
- Firebase Auth (email/password) via the client SDK; ID token exchanged for an
  httpOnly **session cookie** minted/verified by the Admin SDK
- `AuthService` port implemented in `adapters-firestore` (session cookie →
  membership → `Principal`) — the app never depends on Firebase Auth directly
- First login **provisions a personal org** (owner) + default project + the
  three environments; idempotent on subsequent logins
- Protected `(app)` route group guarded by `requireSession()`; public `/login`
  with sign-in/sign-up, friendly errors, account menu + sign-out
- Per-tenant everything: flags, environments, audit are scoped to the signed-in
  user's org (no more dev principal)
- Auth emulator wired in for local dev

**Phase 4 — team & invitations ✅**
- Invite teammates by email with a role (admin/writer/reader); invitations are
  auto-accepted on the invitee's next sign-in (no email delivery needed)
- Multi-org membership + an org switcher (a user belongs to their own org plus
  any they're invited to); active org held in the `ls_org` cookie
- Team page: member list with role editing + removal, pending-invite revoke,
  invite dialog — all gated by RBAC (only owner/admin see manage controls)
- Domain guards: can't demote/remove the owner, can't remove yourself, no
  duplicate/owner invites (7 use-case tests)
- Verified in-browser end-to-end: owner invites → teammate signs up → joins the
  org as Writer → switches between their two orgs → sees the team read-only

**Phase 5 — native SDKs ✅**
- Canonical cross-language **test vectors** generated from `eval-core`
  (`packages/eval-core/test-vectors.json`); every port validates against them
- **Swift** SDK (iOS/macOS) — eval engine + SSE client; `swift test` green
- **Dart** SDK (Flutter) — eval engine + SSE client; vector test green
- **Kotlin** SDK (Android/JVM) — eval engine + SSE client, build-ready
  (`./gradlew test`); no Kotlin toolchain in this env to run it here
- All ports mirror one spec (targeting → segments → murmur3 rollout →
  fallthrough); see [`sdks/README.md`](sdks/README.md)

**Phase 6 — SDK-key management ✅**
- Issue **client** (public) and **server** (secret) keys per environment from
  the dashboard; secret shown once, client keys retrievable later
- Keys stored as sha256 hashes (a `Hasher` port keeps crypto out of the core);
  masked display hints; revoke; RBAC-gated to owner/admin (4 use-case tests)
- Verified end-to-end: a UI-issued key authenticates to the gateway (`200`),
  a bogus key is rejected (`401`) — real apps can now connect

**Phase 7 — segments ✅**
- Manage reusable cohorts: create/edit/delete segments, with included &
  excluded context-key lists (5 use-case tests)
- Flag targeting editor gained an **“is in segment”** clause with a segment
  picker, so rules can reference cohorts instead of repeating conditions
- Verified end-to-end through the gateway: a flag rule “is in segment
  beta-testers” resolves `RULE_MATCH → true` for an included key and
  `FALLTHROUGH → false` for others

**Phase 8 — approvals & change requests ✅**
- Environments can be **approval-gated** (Production is by default); flag
  toggles & targeting edits there become **change requests** instead of applying
- Access model, enforced in the service layer (9 tests): writers may *propose*,
  admins/owners *review*, and **no one reviews their own request** (separation
  of duties); readers can do neither
- `/changes` page: pending queue with approve/reject, history, and per-env
  approval toggles (admin only)
- Verified end-to-end with two users: author's Production toggle → pending +
  “you can’t review your own” → a second admin approves → change applied live

**Phase 9 — percentage rollouts ✅**
- Targeting editor gained a weighted-split control on both rule serves and the
  fallthrough: toggle a serve between a single variation and a **rollout %**,
  set per-variation weights, with live bars and a “must total 100%” guard
- Pure UI work — the engine + murmur3 bucketing already handled rollouts
- Verified end-to-end: a 50/50 default rollout persisted exact buckets
  (50000/50000) and the gateway split contexts ~50/50 with sticky bucketing

**Phase 10 — scheduled changes & segment rules ✅**
- **Scheduled changes**: schedule a flag toggle for a future time; in a gated
  env it still needs approval first (approval defers, doesn’t apply). Due
  changes are swept and applied lazily on page load (a cron would do the same);
  `/changes` shows a Scheduled section with cancel
- **Segment rule-based membership**: segments can include contexts by *rule*
  (e.g. `country is one of IN`), not just explicit keys — a rules editor on the
  segment page (match-any)
- Verified end-to-end: a scheduled toggle applied at its time turning the flag
  on; a segment defined only by a rule matched the right contexts through the
  gateway (IN → true, US → false)

**Phase 11 — flag insights ✅**
- SDKs report evaluation events (`POST /v1/events`); the gateway folds them into
  atomic per-flag counts — total, by variation, by reason (`flagInsights`)
- The JS SDK batches + flushes events automatically (opt-out via `sendEvents`);
  native SDKs will follow the same wire contract
- Flag detail page shows an **Insights** panel (evaluation totals, variation &
  reason breakdowns) per environment
- Verified end-to-end: 10 SDK evaluations aggregated to exact counts
  (`byVariation {0:3, 1:7}`, `byReason {FALLTHROUGH:7, RULE_MATCH:3}`)

**Phase 12 — scheduled targeting ✅**
- The targeting editor can now **schedule** a targeting change (rules, rollouts,
  defaults) for a future time, not just toggles — reusing the same change-request
  + due-sweep machinery
- Verified end-to-end: a scheduled targeting change persisted as a
  `setTargeting` change request and was applied by the sweep at its time

**Phase 13 — native SDK event reporting ✅**
- Swift, Dart and Kotlin SDKs now report evaluation events too (batch + flush to
  `POST /v1/events`, opt-out via `sendEvents`), matching the JS SDK
- Verified end-to-end: the Dart SDK's events aggregated to exact counts through
  the gateway; Swift builds with it; Kotlin mirrors the same contract

**Phase 14 — scheduled-change worker ✅**
- Global due-sweep across all orgs (`applyAllDueScheduledChanges`), so scheduled
  changes fire without anyone browsing
- Two triggers: a standalone `pnpm worker` loop (self-hosting) and a
  secret-guarded `POST /internal/apply-due` on the gateway (Cloud Scheduler)
- Verified end-to-end: a due scheduled toggle applied via the endpoint
  (`{applied:1}`, flag→on), bad secret rejected (401)

**Phase 15 — flag lifecycle ✅**
- **Archive/restore** flags (soft — config untouched, SDKs keep serving);
  archived flags collapse into their own section
- **Stale-flag detection** using collected insights: a flag serving ~one
  variation to nearly all traffic, or a temporary flag untouched for 45+ days,
  is flagged as a cleanup candidate (badge on the list, banner + reasons on the
  detail page)
- Verified end-to-end: archive→restore round-trip in the UI; a 99.5%-dominant
  flag surfaced as “stale” with the reason “Serving ‘on’ to 100% of 1,000
  evaluations”

**Phase 16 — multi-project, version rules & JSON flags ✅**
- **Multiple projects** per org with a sidebar project switcher + create dialog;
  flags/segments/keys/insights are all project-scoped
- **Per-project team access**: writers/readers only see & manage projects an
  admin assigned them (owner/admin see all); enforced through the session so a
  restricted member literally can't select an unassigned project
- **App-version conditions**: `version newer than / older than / equals`
  targeting operators (semver), on top of the existing per-env config and
  attribute operators
- **JSON flag type**: on serves the configured JSON, off serves `{}`
- Verified end-to-end: JSON flag variations, a `semVerGreaterThan 2.0.0` rule
  persisted, a second project created/switched, and a writer assigned only
  "Mobile app" seeing *only* that project's flags

**Phase 17 — project-scoped SDK keys ✅**
- The SDK-keys page is now project-scoped: keys are grouped by environment under
  a project header, each row tagged with its project + environment, and the
  create dialog has an environment picker
- Verified: a client key created for Staging appeared under the Staging ·
  Default project section, with the reveal panel noting “created in Staging”

**Phase 18 — environment management ✅**
- An Environments page per project: rename, add, and remove environments, plus
  the per-env approval toggle (moved here from Changes)
- Adding an env seeds an “off” config for every existing flag; removing one
  cascades its flag configs + SDK keys and is blocked on the last environment
- Verified end-to-end: renamed staging → “Pre-prod”, added a QA env (count 3→4),
  removed it (cascade, back to 3) — all persisted

**Phase 19 — copy targeting between environments ✅**
- A “Copy targeting into {env} from …” control on the flag detail page copies
  rules, individual targets and defaults from another environment (on/off is
  intentionally left as-is)
- Approval-aware: copying into a gated environment becomes a pending change
  request instead of applying
- Verified end-to-end: Staging → Development applied the rule immediately;
  Staging → Production (gated) created a pending `setTargeting` change request

**Phase 20 — unified project/env scheme ✅**
- Onboarding now provisions the default project via the same `createProject`
  use-case new projects use, so every project — default or not — has env ids of
  the form `${projectId}__${envKey}` and the same env template (one source of
  truth, no duplicated seeding logic)
- Verified: a fresh signup gets `…__default__production/staging/development` ids
  and the app renders/works normally

**Phase 21 — flag tags & search ✅**
- Tags on flag creation and inline tag editing on the flag detail page
  (normalized: trimmed, lowercased, de-duped)
- Flags list gained a search box (name / key / tag) and clickable tag-filter
  chips; tags render as chips on each row
- Verified end-to-end: created tagged flags, filtered by tag chip and by search,
  and added a tag on the detail page (persisted)

**Next**
- Publish SDKs to registries; harden for AWS (`adapters-postgres` +
  `adapters-redis-stream` behind the existing ports).

## Develop

```bash
pnpm install
pnpm -r typecheck     # strict typecheck across all packages
pnpm demo             # boots the Firestore emulator + runs the live-delivery demo
pnpm gateway          # run the gateway alone against a running emulator
pnpm worker           # run the scheduled-change sweeper loop (self-hosting)
pnpm emulator         # run the Firestore emulator alone

# Dashboard (needs the emulator running in another terminal):
pnpm emulator                                # Firestore + Auth emulators
pnpm --filter @launchsoftly/dashboard dev    # http://localhost:3000
```

The dashboard uses real Firebase Auth (email/password). Against the emulators,
just open the app, choose **Create one**, and sign up — a personal org, default
project, and environments are provisioned on first login. It talks to the domain
through server actions + the Firestore adapter — the same service layer the
gateway and demo use.

Requires **Node ≥ 20**, **pnpm 11**, and **Java ≥ 21** (firebase-tools 15
requires JDK 21+ for the emulator). If `java -version` shows an older JDK, set
`JAVA_HOME` to a 21+ install before running `pnpm demo`, e.g. on macOS/Homebrew:

```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 21 2>/dev/null || echo /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home)"
```

Tests run on Node's built-in test runner via `tsx` (no build step for dev).
