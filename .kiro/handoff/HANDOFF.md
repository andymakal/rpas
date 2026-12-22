# HANDOFF — Right Path Calendar

Temporary task state for in-flight efforts (per AGENTS.md §Working discipline).
NOT permanent steering. Each section is a separate effort; delete a section when
that effort is complete.

---
# HANDOFF (newest) - Triage workbench BUILT (on development), producer side + production promotion open
Added 2026-12-22 (Kiro, with Bob). Re-verify live state before relying on it. Supersedes the "Triage workbench: agreed plan" part of the Discovery section below.
## What was built
- Light screen "Triage" at /triage-queue (src/app/(internal)/triage-queue/*, src/lib/triage/*, api/triage-queue/*). Old dark /triage untouched.
  Shared queue (work reservation), views "Due now" / "Trying again later" (follow_up_date), hot first then oldest.
  Reached = Bob's four outcomes: yes (appointment via calendar_blocks source_type 'case', OR quote request), no (reasons from lost_reasons context 'triage'),
  later (real date, stays in triage), something else (-> existing_service). Didn't reach = bad-number check + voicemail/text/email (+2 days) + human "send back to the LSP".
  Discovery panel embedded in the middle column (TriageDiscovery) with the who-is-this-for picker (spouse/child added as a light household customer, no case).
- Quote request: new stage quote_requested ("Producer preparing quote"), cases.producer_id + follow_up_date = reach-out-by. Producer's quote later moves it to quoted (existing referral page).
  Added to Referrals list page and PRODUCER_STATUSES on the referral edit page (Andy's dark screens, two one-line edits; tell Andy).
- My Work: work function 'triage' (migration 20261222160000_triage_workbench.sql, dev only so far), Priorities card "Referrals to triage", Assistant step (ZEN rule r4c, band calls rank 9).
## Production (done 2026-12-22)
- PROMOTED: eight migrations applied to production with the local CLI (verified read-only), then PR #53 merged to main (7569d39); Vercel production deployment Ready. Discovery, Triage (/triage-queue), quote requests are live. Old /triage unchanged.
- Production My Work now shows Triage to Gabe/Dulce (primary) and Angie/Nikki/Eunice/Bob (support); Quote requests to Ashley/Tyler/Lucas/Andy/Bob. Tell Andy about the edits to his dark referral screens and the merge routes.

## Open
- Producer receiving side is minimal: the case shows in Referrals with the new stage and producer. No My Work card for producers yet ("Quote requests to prepare").
- Triage call guide (talking points / script) not written; Bob supplies wording. Required-note rules: none (Bob dropped them).
- Dev test data left: customer "Zztest Triage" (case 67f6fd17-80ad-47e2-bd9b-31429d8a610d, not_interested; a confirmed calendar block with Tyler on 2027-01-05), household "Zztest Ortiz" on Joan Marie Ortiz.
- Gotcha: `npx tsc --noEmit` can print nothing and hide errors; use `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` and read the exit code.
---
# HANDOFF (newest) - Discovery panel (built, on preview) + Triage workbench (NEXT)
Added 2026-12-22 (Kiro, with Bob). Re-verify live state before relying on any of it.
Read DISCOVERY_DESIGN.md too (v2; it predates a few changes listed below).

## Where things stand
- Discovery (light discovery for a referral) is BUILT and on the development preview
  (https://bobdev.therightpathagency.com/discovery). Bob has tried it and is happy
  with the direction. It is a host page for the panel; Triage will embed the same panel.
- The Triage workbench is NOT built. Audit and plan are below.
- Nothing from Discovery is on `main` or in production EXCEPT the security fix below.

## Production vs development (verify with `supabase migration list` / read-only SQL)
- IN PRODUCTION (applied 2026-12-21): 20261221200318_restrict_customers_select_columns.sql.
  It revoked table-wide SELECT on `customers` from `anon` and `authenticated` and granted
  back only id, agency_id, is_test, first_name, last_name, phone. Reason: agency logins could
  read health columns and `customers.fact_finder` (66 of 68 hold an SSN) through the database
  API. Our screens never did (the portal reads with the service role).
- ON DEVELOPMENT ONLY, NOT YET IN PRODUCTION (apply in this order, with Bob's go):
  20261221203352_discovery_schema, 20261221204416_discovery_merge_customer,
  20261221204610_discovery_merge_flag_reset, 20261221212146_discovery_reason_labels,
  20261221214247_discovery_health_excellent, 20261222132049_discovery_reason_groups_and_children.
  Production path that works: see memory "prod-migrations-actual-path" (link prod, dry run,
  `supabase db push --remote --yes`, verify, relink to dev `buoztddompdsuccfcixk`). The GitHub
  production workflow does NOT work. The code is on `development` only (not merged to `main`).
- Apply the discovery migrations BEFORE merging the code to main. The two merge routes (below)
  call new database functions, so merging code first would break merges.

## What exists (file map)
- Data (all server-only: RLS on, no policies, grants revoked from browser roles): tables
  discovery_reason_types (has display_group), case_discovery, case_discovery_reasons,
  person_health_observations, case_discovery_1035, case_discovery_mortgage,
  case_discovery_children; view person_current_health; functions discovery_merge_customer and
  discovery_merge_case (they raise a transaction-local flag so the person/case lock trigger allows a merge).
- Rules (pure, tested): src/lib/discovery/options.ts, rules.ts, rules.test.ts (`npm run test:dd`, 328 pass).
  Browser and server run the same validatePayload. Server data access: server.ts. Routes: src/app/api/discovery/**
  (GET context, POST create, PATCH [id], POST observations, PATCH observations/[id]); all use
  requireInternalAdmin (route-helpers.ts); the author comes from the verified session.
- UI Legos in src/components/workflow (exported from the barrel): DiscoveryPanel, HealthObservationPanel,
  HealthFactsFields (+ CompactField), OptionChoice (radios), ReasonChecklist (themed columns),
  FormSection, DiscoveryGlance. Host: src/app/(internal)/discovery/{layout,page,DiscoveryClient}.tsx;
  registered in components/layout/workflow-routes.ts. No sidebar link yet.
- Merge routes edited: api/cases/[id]/merge and api/customers/[id]/merge (Andy's) each got a step 0 that calls
  the discovery merge function. Tell Andy.

## Decisions Bob made (do not re-open)
- A saved fact about a person is a dated row. TWO different actions: "Correct" edits that row in place
  (stamps edited_at / edited_by); "new information" adds a new row and keeps the old. Reopening a discovery
  edits it AND the health entry saved with it in place. "Add" on the Health entries card = new information.
- Health is kept forever; no purge job. Compliance for unlicensed staff: not a concern (everyone will be licensed).
- Health answers: Excellent, Good, Fair, Not good, Not sure. Tobacco: Non-smoker, Quit, Smoker, Not sure.
- UI: compact; radios and checkboxes, not big buttons; no explanatory text on working screens (that is mentoring);
  answered items in teal; height is a dropdown (ft 1-8, in 0-11), weight 3-800.
- Deadline and "other advisor" were removed from the screen (columns still exist, unused; drop later if Bob agrees).
- The form opens by itself (saved discovery, else blank). "Another" (Discoveries card) starts a second one.
- Quotes: we are not a quoting machine. A quote request from triage is a REQUEST TO A PRODUCER like an appointment
  but with no fixed time (reach-out-by date, required note on what problem they want solved), never sent from triage.

## Triage workbench: agreed plan (build next)
- New LIGHT screen called "Triage", opened from My Work. Keep the old dark /triage untouched in case it fails.
  Use a different route (not decided; /triage is taken). Reads cases with internal_status = 'triage', is_test false.
  Gabe works it first thing each day; order hot first, then oldest. Reuse the Quote Follow-Up pattern
  (lib/quote-follow-up/*, api/quote-follow-up/*, three-column workbench, useWorkReservation).
- Call flow = the shared call pieces (CallButton, BinaryChoice Reached?/Didn't reach, VoicemailAttempt/TextAttempt/
  EmailAttempt with the existing SCRIPTS; Didn't reach logs a touch, follow-up +2 days via /api/cases/[id]/touch).
- Reached = Bob's four outcomes (CallOutcomeChoice; memory "reached-call-four-outcomes-settled"):
  yes = appointment (ScheduleAppointmentPanel, a calendar_blocks row) OR quote conversation (new request, below);
  no = not interested with the triage lost reasons; later = callback with a real date; something else = existing service.
- Embed the Discovery panel in the work area; prefill from the referral (suggestKind / suggestReasons exist).
- Quote request needs: a new stage (proposed label "Producer preparing quote") = migration + stage_translations row,
  producer + follow-up date on the case; then the producer's quote moves it to `quoted`, which Quote Follow-Up already works.
  UNVERIFIED: how a producer sees and takes these (check My Work; reuse the Quote Follow-Up take/own pattern).
- Re-warm: "Send back to the LSP" (lsp_contact_needed) as a human-decided button, like Quote Follow-Up. Never automatic.
- New routes must NOT insert case_status_history: a DB trigger already records every status change (the old routes
  write it twice, so history is double-counted).
- Audit numbers (corrected, 60 days, exits from triage): appointment_set ~104 events, quoted 72, re-warm 50,
  not interested 24, existing service 14, application submitted 6. Production had 11 triage cases at audit time.
  Entries into triage come from: LSP referral form, staff log-case, lead import, household promote, missed appointment
  (back from appointment_set, ~52 in 60 days), LSP re-engaged, "Return to Triage" buttons.

## Known gaps / follow-ups
- A covered person other than the referred customer (spouse, child) is NOT supported: v1 records the referred person only.
  The first referral Bob opened said "life insurance for his wife". Plan: a person with facts is a `customers` row;
  create a lightweight customer (like the household-contact promote route) when discovery is taken for them.
- The referral page and customer card do not show discovery yet (no "At a glance" card there); the legacy customers
  health columns (tobacco_use, height/weight, health_notes) and customers.fact_finder still exist and are read by ~10 files.
- No sidebar link and no My Work card for Discovery.
- Cash value "as of" falls back to the day we looked when the policy has no value date.
- Clearing every health answer on a reopened discovery leaves the saved health entry in place.
- Four old tables have 0 rows and 0 code refs: households, policies, reviews, life_events. Not touched; retire only with Bob's yes.
- The Vercel CLI sign-in expires about every 8 hours: the first deploy fails "Not authorized" and renews; run it again.
  scripts/deploy-preview.ps1 refuses to start under 20 minutes left; deploy by hand (vercel deploy --force --scope
  makal-financial-services-llc, then vercel alias set <url> bobdev.therightpathagency.com --scope makal-financial-services-llc).

## How to test and work (recipes that worked)
- Local check: `npm run dev -- -p 3100` via control_pwsh_process; sign in as dulce.test@rpas-dev.local / "password"
  (dev DB only; .env.local points at buoztddompdsuccfcixk). Drive it with the Playwright tools; the preview is behind a sign-in.
- Use a tall viewport (e.g. 1440x1300) for full-form screenshots; delete the .shots folder afterward. Wait ~14 s after load.
- Bob saved real-looking test data in dev: a discovery on Kranti Bandi (case 28ffc1b3-40f4-4052-8c71-0c79fb2ea165). Leave it.
  Delete only rows you create (author_name 'dulce.test'): child tables first, then observations, then case_discovery.
- PowerShell 5.1 quirks: a script that defines a function then errors can swallow all later output; a here-string or
  `${...}` template literal inside a double-quoted string gets mangled (use str_replace for TSX with template literals);
  files here are mixed CRLF/LF, so scripted multi-line replacements need CRLF-aware matching; `$args` is reserved.
- Bob's working style: plain English, no option menus (decide, build, test, report), wants me to drive the browser,
  hates filler text on screens, wants compact layouts. Do not build when he asks only for an explanation or a plan.
---
---

# HANDOFF (newest) — Quote Follow-Up + main/development reconciliation
Added 2026-12-04. SHIPPED TO PRODUCTION 2026-12-04 (PR #39, merge 6de6234,
Vercel dpl_Bnfk6AJZZt21CrpcwpT9KxpQqbur). main == development. Re-verify live
state before relying on any of this.

## Where it stands
- Quote Follow-Up workflow built on development: My Work card (Priorities &
  Commitments, under promised callbacks) -> /quote-follow-up three-column
  workbench (action / information / history). Views: My quotes / Unassigned /
  Assigned (+ Whose). Reads cases at BOTH quote stages: `quoted` and Andy's
  `quote_no_contact`. Didn't reach = Andy's No Contact (quote_no_contact, +3
  days); Send back to the LSP = Send to Re-Warm (lsp_contact_needed). Code:
  `src/lib/quote-follow-up/*`, `src/app/api/quote-follow-up/*`,
  `src/app/(internal)/quote-follow-up/*`.
- `main` (55 commits of Andy's work) merged into development (7cd5da9). The one
  conflict (two quote cards on My Work) resolved to OUR card; Andy's
  "Quote Follow-ups Due" list and its my-work/page.tsx query were dropped.
- Verified on DEV against the real routes (throwaway script, cleaned up): take,
  stale take 409, non-team 400, no-contact, second miss, send to LSP, moved-on
  409, starting now, history written once, touches prefixed.

## Migration reconciliation (important)
- main had migration VERSION COLLISIONS (two files, one version) at
  20261106000001, 20261121000001, 20261122000001, 20261124000001, so Andy's files
  were silently skipped by the ledger. Renumbered Andy's files to
  20261203000002..09 (all idempotent). Added 20261203000010 for schema Andy
  hand-applied to PROD with no file (cases owner cols, policy owner/insured/
  beneficiary FKs, customers.customer_number + seq, carrier_forms + RLS,
  quote_no_contact stage, appointment_set label, PIMCO). Definitions read from
  live prod; the file is a no-op on prod.
- DEV DB now matches PROD schema (987 public columns each); ledger through
  20261203000010.
- The CLI in this workspace is LINKED TO DEV (buoztddompdsuccfcixk). It was
  linked to prod before.

## Production (done)
- Prod DB: dry run, then supabase db push --include-all applied 20261130000002
  through 20261203000010 (12 files). Prod ledger 136 rows, latest 20261203000010,
  987 public columns (matches dev). Only data change: 12 cases got lsp_name /
  lsp_email backfilled from their agent record (Andy's migration).
- CLI relinked to DEV afterward.

## Open findings
- Stage history is written TWICE app-wide: the DB trigger
  case_status_history_trigger already records every status change, and the case
  PATCH route and Andy's /api/cases/[id]/quote-follow-up also insert. Fixed only
  in our route. Fix the others with Andy.
- cases.annual_premium holds a MODAL premium on quotes (Andy's quote step; mode
  not recorded). Shown as "Premium (as quoted)". Raise with Andy.
- "Starting now" -> app_submitted also stamps submitted_at (Bob to decide).
- Imported quotes (no 'quoted' history) lose their quote date once moved to
  quote_no_contact; shown as not on file.
---
---

# HANDOFF (newest) — Servicing-Agent Capture, STEP 1 (Verify) — SHIPPED TO PRODUCTION

Added 2026-11-03. This effort's step 1 is COMPLETE and live in production. This
section is reference for the NEXT steps of the capture workflow, not unfinished
step-1 work. Re-verify against the live DB before relying on specifics.

## The workflow and where it stands

Servicing-Agent Capture is the whole process of establishing that Right Path is
the servicing agent on inherited/back-book customers' policies — the GATE that
unlocks seeing a policy and running the 1035 review (Everlake blocks non-SAs
from statements/illustrations). The authoritative spec is
`.kiro/specs/servicing-agent-capture/requirements.md` (groundwork + step-1
requirements; the IPF "the value is the existing unserved book" basis).

Full workflow order (spec): 1) VERIFY not-SA ← SHIPPED; 2) reach the customer
(email + Guided Call Workbench); 3) get authorization (form, wet signature);
4) carrier confirmation (sa_status→confirmed, already built); 5) hand-off to
review/1035. Steps 2-5 largely already exist in the stewardship lifecycle; the
only thing step 1 added in front of them is the verify gate.

## What step 1 shipped (LIVE in production + dev, branches in sync)

- The `sa_status` model is settled (3 values, no schema change): `unknown` =
  nobody checked; `confirmed` = we ARE the SA; `not_on_file` = checked, we are
  NOT (the "verified not-SA" state; never shown to operators as that literal).
- Everlake-eligible carrier rule (HARDCODED, frozen blocks):
  `src/lib/policies/everlake-carrier.ts` `isEverlakeCarrier()` — true for any
  carrier containing "allstate" or "everlake", or exactly "Lincoln Benefit Life"
  (LBL = the old Allstate life block, a DIFFERENT company from Lincoln
  Financial). Bare "Lincoln" / "Lincoln Financial" / "Lincoln Financial Group"
  are NOT eligible. (+ `.test.ts`.) Verification is a MANUAL Everlake Agent
  Portal Contract Look-Up: copy policy number → search → found = SA, "couldn't
  find" = not SA.
- `verify_servicing_agent` work function (migration
  `20261130000001_verify_servicing_agent_work_function.sql`, sort_order 5, no
  license gate) + agency-wide `primary` producer_work_functions for the same
  operators who hold `research`. Applied to DEV by the workflow; applied to PROD
  by hand via the Supabase SQL EDITOR including the ledger insert (prod ledger
  matches the file, no drift). `WorkFunctionKey` union updated; `ACTIVITY_GUIDANCE`
  entry added.
- My Work surface: the activity LEADS "Available work" (it is the gate). Ordering
  lives in `src/lib/my-work/direction.ts` `FIXED_WORKFLOW_ORDER` (verify first),
  NOT the ZEN band — the Available-work plan is a FIXED workflow sequence. Count
  is unverified POLICIES (per-policy work), computed in
  `src/lib/my-work/composition.ts` inside the `if (proj)` block from one Everlake
  read.
- The verify SURFACE: `/projects/[id]/verify-servicing-agent` (page + client) with
  Contact-Research chrome (title "Verify Servicing Agent", Back to My Work) and
  the GET/PATCH API at `/api/projects/[id]/verify-servicing-agent` (GET = live
  worklist filtered to Everlake carriers; PATCH = per-policy sa_status write,
  guarded to Everlake carrier + project membership, last-write-wins).
- The GATE (sibling of the EXISTING determination gate): pure predicate
  `verifyBlockedForPolicies(policies)` in `src/lib/projects/workflows.ts` next to
  `onboardingCompleteForPolicies` — true when ANY Everlake policy is `unknown`. A
  blocked customer is pulled OUT of all downstream My Work (board outreach + its
  sub-populations, operations_prep, determination, derived onboarding, contact
  research) in `composition.ts`, mirrored in `scope.ts` for search parity, and
  surfaces ONLY under Verify. Clears when every Everlake policy has a definite
  answer. Non-Everlake never blocks. (+ predicate test in `workflows.test.ts`.)
- Shared-worklist freshness: the verify client RE-FETCHES the live worklist after
  each record/skip (no stale in-memory walk), so two operators clearing a batch
  never re-check each other's policies. DELIBERATELY no per-policy claim/lock
  (a ~5s factual lookup once at project start doesn't warrant it; the per-policy
  write is last-write-wins so a same-instant collision is harmless).

Shared LEGOS extracted this effort (barrel `@/components/workflow`): `CopyField`,
`BinaryChoice`, `DoneSkipActions`, `VerifyServicingAgentCard` (pure composition
of those + the existing `CallMentorCap`). Steering `ui-composition-vocabulary`
gained a "build-as-a-Lego-first" section.

Production path this effort: PR #26 (surface + Legos), PR #27 (gate), PR #28
(live shared worklist), all merged to `main`; prod migration applied via SQL
editor. `development` fast-forwarded to `main` (in sync). Verify baseline: `npx
tsc --noEmit` clean, `npm run test:dd` 267/267, `npm run build` clean.

## Live facts (verified this session; re-verify before relying)

- PROD service_policies: ~10,151 non-test; sa_status default `unknown`; CHECK
  (unknown|confirmed|not_on_file). The Q4 1035 Review project (142 customers)
  has ~176 Everlake-unknown policies to verify; gate blocks 137 of 142 members
  until verified (expected — work concentrates at Verify).

## Open / next (NOT blocking; deliberate follow-ups)

1. Steps 2-5 of the capture spec are the real next build — but they largely reuse
   the EXISTING stewardship lifecycle; confirm what (if anything) each step needs
   beyond the gate before building. Walk them one branch at a time with Bob
   (he wants business decisions surfaced, engineering sequencing made for him).
2. The CALL-WORKFLOW REDESIGN ("didn't connect" branch) is a SEPARATE in-flight
   effort — see its own section below. It is downstream (step 2's call branch).
3. Light-page Lego SWEEP (agreed, later): rebuild `GatewayLookup` and the call
   panel's Reached/Didn't-reach on the new `CopyField`/`BinaryChoice`/
   `DoneSkipActions`; rename `CallMentorCap` to a general mentoring name. Light
   pages only; Andy's dark screens untouched; done as pages are touched.
4. DATA SCRUB (Bob's): 64 bare-"Lincoln" policies (all annuities, Lincoln
   Financial product markers like i4LIFE/ProtectedPay in coverage_status — almost
   certainly Lincoln Financial, NOT LBL, so NOT Everlake). Relabel to their true
   carrier so the Everlake rule stays correct. Also the broader dirty-carrier
   normalization (Corebridge/NFS/Protective casing dupes, "no sure", "Protective
   Life (screenshot)") — general hygiene, not Everlake-affecting.
5. PROD migration mechanics: the GitHub `Supabase migrations` workflow still
   lacks the `SUPABASE_DB_URL_PRODUCTION` env secret + the Production reviewer
   gate (needs the prod DB password, which can only be RESET not revealed — Bob
   declined to reset). DECISION: apply prod migrations via the Supabase SQL
   EDITOR (run the committed migration SQL + the `schema_migrations` ledger
   insert) going forward. Fine as-is.

---
---

# HANDOFF — Right Path Calendar

Last updated by the session that shipped Calendar Layer A (the precision
promised-callback + exact-time appointments) and the two-axis callback rework.

## Where things stand

Branch: `development` (in sync with origin). Everything below is committed,
pushed, and LIVE on the shared preview `https://bobdev.therightpathagency.com`.

PRODUCTION STATUS UPDATE (2026-11-02): development was fully promoted to
production. PR #25 merged `development` → `main` (40 commits: the call panel,
Calendar Layer A, declined basin, contact cleanup, bad-number history fix), the
app deployed to production via Vercel, and ALL production database migrations
were applied and verified (prod ledger 122/122, latest `20261129000001`, no
drift, no data loss). So `calendar_blocks` + the other three recent migrations
are now LIVE on the PRODUCTION database, not just dev. `main` is current with
`development`. Re-verify against the live DB before relying on this.
Known gap (not blocking): the GitHub production-migration workflow still lacks
its `SUPABASE_DB_URL_PRODUCTION` env secret and the Production reviewer gate —
an admin (Andy) setup task; the migrations this round were applied directly.

Shipped commits (most recent last):
- `calendar_blocks` spine + Layer A precision callback + exact-time appointments
  on My Work + double-booking guard + emitted `.ics`.
- Exact time is a half-hour dropdown (7:00 AM–9:00 PM), not free entry.
- Two-axis callback rework (see below).
- Steering: added `prefer-off-the-shelf` (in efficient-execution.md) and
  `calendar-is-the-spine.md`; fixed claim-location drift in AGENTS.md +
  ipf-integration.md (claim is `stewardship_outreach.claimed_by_producer_id`,
  NOT `action_context.claimedByTeamMemberId`).

Verification baseline: `npx tsc --noEmit` clean, `npm run test:dd` 259/259,
`npm run build` clean.

## The design is the source of truth

`CALENDAR_DESIGN.md` (repo root) is the authoritative design: the spine, the
`calendar_blocks` shape, the timezone/DST invariant, and the three-layer build
plan (A shipped; B and C not built). Read it first. The two new steering files
(`.kiro/steering/calendar-is-the-spine.md`, and the prefer-off-the-shelf section
of `.kiro/steering/efficient-execution.md`) are the standing rules.

IPF (`bobpfromm/ipf-stewardship`, PRIVATE github repo) is the functional
blueprint and was used as the source of truth throughout. Access it with the
`gh` CLI (e.g. `gh api repos/bobpfromm/ipf-stewardship/contents/<path> --jq
.content` then base64-decode). Key IPF references used: `src/domain/shared/
future-commitment.ts` (buildHalfHourSlots), `src/lib/daily-direction-engine.ts`
(the 15/15/60 commitment lifecycle), `src/lib/outreach-decision-engine.ts`
(preferred-window / contact-opportunity), `supabase/migrations/2026092911*
_producer_appointment_has_time.sql` and the `episode_next_actions` baseline.

## What Layer A actually does now (the two-axis model)

The Guided Call Workbench Defer path (`OutreachCallPanel.tsx`) captures a
promised callback on TWO axes:
- WHEN: a specific date (date picker) OR recurring weekdays (Mon–Sat chips;
  Sunday is never a work day).
- TIME: an exact half-hour time (specific-date only → an appointment) OR one or
  more time bands (9–12 / 12–3 / 3–6 / 6+, with an "Any" select-all) OR any time.
- recurring + exact is DISALLOWED (an exact time needs a real date).

An EXACT (specific-date) time creates a `calendar_blocks` appointment owned by
the acting producer, guarded against double-booking (kind-aware), emits an `.ics`
the operator sends from Outlook (Right Path never sends), and surfaces on that
producer's My Work Priorities via the (now live) rank-1 `exact_time_commitment`
ZEN band with dual-clock labels. A recurring availability has no single due
date; it resurfaces on the NEXT matching weekday (and each matching day after).
History preview shows date+time for an appointment, days×bands for recurring.

## Key files (calendar)

- `src/lib/calendar/callback-precision.ts` — PURE rules: `CallbackCommitment`
  {whenMode, date, days, timeMode, clock, bands}, `validateCallback`,
  `hasExactTime`, `resolveExactInstant`, `resolveDueDate` (next matching
  weekday), `commitmentSummary`, `buildHalfHourSlots`, `TIME_BANDS`, `WEEKDAYS`
  (Mon–Sat). (+ `.test.ts`)
- `src/lib/calendar/ics.ts` — `buildAppointmentIcs` (RFC 5545 via ical-generator;
  passes a ZONED luxon DateTime so the stated local time never server-shifts).
  (+ `.test.ts`)
- `src/lib/calendar/customer-zone.ts` — `deriveCustomerZone(state)` (customers
  has no tz column; derived from state; ambiguous states flagged). (+ `.test.ts`)
- `src/lib/calendar/appointments.ts` — `intervalsOverlap`, `isDoubleBooked`
  (kind-aware: appointment/busy conflict, hold never), `createGuardedAppointment`.
  (+ `.test.ts`)
- `src/components/workflow/CallbackPrecision.tsx` — the Lego (barrel-exported).
- `src/app/api/calendar/appointments/route.ts` — POST create-appointment route.
- `supabase/migrations/20261129000001_calendar_blocks_spine.sql` — the spine
  table + `producers.time_zone`. APPLIED to the dev DB and committed (ledger and
  file agree; no drift).
- My Work surfacing: `src/lib/my-work/composition.ts` (reads calendar_blocks,
  sets `hasExactTimeCommitment`, builds `appointments`), `types.ts`
  (`MyWorkAppointment`), `MyWorkClient.tsx` (`AppointmentsCard`).

## Live schema facts (verified; re-verify before relying on them)

- `calendar_blocks` exists: kind in ('appointment','busy','hold') — 'hold' NOT
  'reservation' (collides with the UNRELATED `work_reservations` soft-lease
  table). producer_id NULLABLE. starts_at/ends_at timestamptz + stated_time_zone
  text. has_time bool. customer_id (appointment only). source_type/source_id
  (non-owning backref). claimed_by/claimed_at. is_current/superseded_* history.
- `producers.time_zone` added (home IANA zone; nullable).
- `customers` has `state` + `zip`, NO timezone column.
- Recurring days×bands availability is stored on
  `stewardship_outreach.action_context.callbackWindows` {whenMode,days,bands}
  (soft fact; NOT yet read by any surface — a Layer C read).

## NEXT UP — the agreed next build: MISSED-COMMITMENT CHASE

This is a SEPARATE, scoped build (not started). Two distinct chases:
- Missed EXACT-TIME appointment ("call at 2," no answer): a HARD same-day chase —
  keep calling through the booked block (~2:00, 2:15, 2:30), plus a text, plus an
  email ("we had this set up, you missed it, what now?"). Reuse IPF's 15/15/60
  lifecycle (`COMMITMENT_ACTIVE_BEFORE/AFTER_MINUTES=15`, `COMMITMENT_MISSED_
  MINUTES=60`) from `daily-direction-engine.ts`. Never silently wait a week;
  never auto-terminate; a human decides (matches AGENTS.md doctrine).
- Missed RECURRING day ("Mon/Tue/Wed after 3," no answer Monday): text+email
  "called after 3 as you asked, we'll try tomorrow or set a time," repeat each
  matching day, then after a full calendar week with no response escalate to
  "we tried as you asked and haven't heard back" (then it's ghosting → existing
  nonresponsive/refusal handling).
- BLOCKER on this build: the customer-facing TEXT and EMAIL scripts go out on
  Allstate's rails (email via the mailto/Outlook generate→send→confirm contract;
  Right Path never sends). DRAFT the scripts for Bob's approval BEFORE wiring
  them; do not invent final customer wording.

## Also outstanding (designed, not built — CALENDAR_DESIGN.md)

- Layer B: appointments as claimable work — claim / release / REASSIGN-to-named
  / escalate, offered to a producer GROUP (tiers), reusing producer_work_functions
  + project_escalation_contacts. The Gabe-offers-9am-to-the-group flow. Needs:
  a support-ORDER rank (secondary/tertiary — not in the schema yet), a
  reassign-to-named action, escalation-alert surfacing, and graded life-producer
  capability tiers in the work_functions catalog.
- Layer C: the real calendar — declared working hours, duration-aware slot
  packing, group availability ("who's open at 9?" = per-person FILTER over the
  eligible tier, NOT an intersection), the resource-timeline UI, and reading the
  stored callbackWindows. Adopt a slot-math lib (timeslottr / The Booking Kit)
  per the off-the-shelf rule; Cal.com went private (April 2026) — do NOT adopt a
  whole booking platform (second app / public booking pages violate one-app and
  the Allstate no-third-party-scheduler rule).

## Working-rule reminders for the next session

- `development` is the shared line; `main` is production — do NOT touch main.
- Deploy = `vercel deploy --force` → `vercel alias set <url>
  bobdev.therightpathagency.com` → `vercel inspect` (a git push alone does NOT
  update the preview). Completion = live at the stable alias.
- Verify in proportion to risk; the zone/DST math is the one area that earns
  real tests (a type-check can't catch a server-zone shift — it already bit once).
- Delete this file when the calendar effort is complete.


---
---

# HANDOFF (second active task) — Call-Workflow Redesign: the "didn't connect" branch

Separate in-flight effort from the Calendar task above (appended per AGENTS.md:
do not overwrite another active task's handoff). Delete this section when the
call-workflow redesign spec is built and shipped.

Added by the session (2026-11-02) that fixed bad-number history wording and
synced dev↔prod. That session's own work is DONE; this section is the NOT-STARTED
redesign it teed up.

## Why this exists — the real case that exposed the defect

Harley Anderson (prod customer `f56159a0-1bae-45dd-87ca-f306d1607c87`) was
marked a "bad number" today and ejected to Contact Research. The number pulled
was `(610) 237-0662`. When Bob researched it in Gateway, that 610 was a HOME
number marked Allstate Do-Not-Call, with a CELL number also on file as
secondary. So "bad number" was the wrong classification (the number wasn't
dead — it was DNC), AND a usable alternate existed. The current flow threw the
number off the record and made the operator pick the customer back up in a
separate Research pass later.

Bob's point: when a call doesn't connect, the operator should be able to RECOVER
IN ONE SITTING — look up a better number in Gateway, update the customer, and
try that number — not bounce the customer out to a separate queue and come back
through multiple round trips. The system collapses too many distinct outcomes
into one yes/no "Is this a working number?" button.

## What was ALREADY shipped this session (the quick fix only — DONE, verified)

Bad-number history prose was trimmed and the dialed number surfaced. The history
line now reads e.g. `Called. Number not working. (610) 237-0662` instead of the
old `Called customer. Number is not working. Customer referred to Contact
Research.` Implemented in `src/lib/stewardship/customer-history.ts`:
- `describeHistoryNote` appends the dialed digits recovered from the existing
  value-scoped `[channel-unusable:<digits>]` marker (via `unusableValueFromNote`
  from `outreach-attempts.ts`), formatted with `formatPhoneDisplay` from
  `@/lib/contact-input`. Shows ONLY for a real 10-digit value.
- The three bad-number `SYSTEM_DESCRIPTIONS` entries now describe as
  `Called. Number not working.`; the guided-call Next-History-Entry preview
  (`describeCallSelection`) trimmed to `Number not working.`
- DISPLAY-ONLY: stored `case_touches.notes` are untouched; old rows re-render
  with the number because the digits were already in the marker.
This is committed, on `development`, live on preview, AND now in production.

## THE REDESIGN — NOT STARTED. Build it as a SPEC, walked step by step with Bob.

Bob is a financial professional, NOT an engineer. He has explicitly said: make
the engineering/sequencing calls yourself, do NOT hand him technical decisions,
and only surface genuine BUSINESS decisions (e.g. final customer-facing wording,
how a workflow should behave operationally). Walk the workflow one branch at a
time — "when we get to THIS step, here's what should happen next" — because the
branches cannot all be brainstormed up front. This is exactly what Specs are for.

First branch to design (the agreed starting point): the moment an outbound call
DOES NOT CONNECT. Today that is the single `badNumber` toggle in
`OutreachCallPanel.tsx` ("Is this a working number? Yes / Bad number"). The real
distinct outcomes are at least:
- No answer (fine — existing cadence handles it; schedules next call).
- Do-Not-Call on THIS number, but another number may be usable.
- Wrong / dead / disconnected number (truly bad: blocked or no longer exists).
- A better number exists in Gateway → switch to it, UPDATE the customer, and
  CALL it now, all in one sitting (no eject-to-Research round trip).

Open business decisions to resolve WITH Bob as the spec is walked (do not guess):
1. Should the first "didn't connect" question stop being yes/no and instead be
   the real outcome set above? (Bob leans yes.)
2. Should "bad number" even clear `customers.phone` immediately, or keep the old
   number until a replacement is confirmed? (Harley argues: don't vanish the old
   number before there's a replacement.)
3. Do-Not-Call: should Right Path RECORD a DNC flag per number (so a DNC number
   is never re-presented to call), or is DNC just context read from Gateway for
   now? (A new DNC flag = schema/scope signal — surface it, don't silently add.)

## Key files for the redesign

- `src/app/(internal)/stewardship/call/OutreachCallPanel.tsx` — the Guided Call
  Workbench panel. The `badNumber` state + "Is this a working number?" toggle
  (~line 128, ~564) is exactly what this redesign reworks. Reached/Didn't-Reach
  flow, channel Legos (voicemail/text/email), single "Record this attempt".
- `src/app/api/stewardship/[id]/route.ts` — the write path. `call-outcome` and
  `record-attempt` branches write `case_touches`; the bad-number branch writes
  the value-scoped unusable marker AND nulls `customers.phone`/`phone_verified_at`
  when (and only when) the transition routes to research-needed (~line 1002+).
  Any change to "when is the number cleared" happens HERE.
- `src/lib/stewardship/customer-history.ts` — history display (already touched).
- Contact standard: `src/lib/contact-input.ts` — one phone column, bare digits
  stored, `(XXX) XXX-XXXX` on render. `customers` has ONE `phone` column (no
  separate home/cell) — confirmed. A "secondary number" concept would be new.
- UI vocabulary (steering `ui-composition-vocabulary`): Lego → Panel →
  Workbench → Workflow. New controls are Legos in `src/components/workflow/`,
  barrel-exported; `primitives.tsx` is frozen. The Guided Call Workbench is
  specifically the OUTBOUND outreach call; post-reach branches are
  workbench-specific, not a global outcome set.

## Working-rule reminders (same as calendar task)

- `development` shared; `main` is production — only touch main via an authorized
  focused PR. dev↔prod are currently IN SYNC (see production status update above).
- Deploy to preview: `vercel deploy --force` → `vercel alias set <url>
  bobdev.therightpathagency.com` → `vercel inspect`. Deploy with
  `--scope makal-financial-services-llc` (a bare `vercel deploy` returned "Not
  authorized" this session; the team scope fixed it).
- Supabase MCP: `supabase-development` (read/write) and `supabase-prod-readonly`
  (read only) are available to verify live schema/data.
- Delete this section when the call-workflow redesign is shipped.


---
---

# HANDOFF (third active task) - My Work: assistant-driven board - SHIPPED, follow-ups open

Added 2026-11-03 by the session that redesigned My Work. The redesign itself is
LIVE IN PRODUCTION (PR #32, `main` at f905eec, production deploy Ready
2026-11-03 23:09 Central). This section is reference for the follow-ups, not
unfinished redesign work. Delete it when the follow-ups below are done or dropped.
Re-verify live facts against the database before relying on them.

## What shipped

Three columns, each answering one question: Priorities & Commitments (what needs
my attention), Assistant (what should I work on now, and why), Available Work
(what else could I work on). Mentoring accompanies items; there is no longer a
separate Practice Direction column (Today's Focus moved left, responsibilities
sit under the Assistant).

- Available Work: four universal classes (Preparation, Outreach, Customer
  Engagement, Casework). Classification keys off the working-plan STEP key, not
  the work function, because `outreach` spans three classes.
  `src/lib/my-work/work-classes.ts`. Per-class carets plus an additive
  Expand all / Collapse all on the title line.
- Filters: Project (unchanged) and Work type (the four classes). The old Activity
  filter is gone. Work type narrows the Assistant and Available Work, NOT the
  "See all available work" inventory (that stays grouped by work function) and
  NOT Priorities & Commitments.
- Assistant: a new GoRules ZEN rule, `src/rules/my-work-assistant.json`, ranks
  each working-plan STEP. Companion to `my-work-priority.json` (which still ranks
  work functions). Evaluator is `evaluateAssistantVerdicts` in
  `src/lib/my-work/engine.ts` (server only). Pure normalization and client
  ranking are in `src/lib/my-work/assistant.ts`. Call hours are in
  `src/lib/my-work/call-hours.ts`. `page.tsx` pre-evaluates all four
  call-hours/backlog combinations and the client picks one against a live clock
  (30 second tick), so it flips at 9 am and 6 pm Eastern with no reload.
- `direction.ts`: a project step is kept at zero only if it is the worker's own
  (responsibility or routable/assist status). This is why Determination does not
  appear for non-producers. A test covers it. Baseline now: `npx tsc --noEmit`
  clean, `npm run test:dd` 271/271, `npm run build` clean.

## Decisions Bob made (the business rules in the rule file)

- Commitments (appointments, promised callbacks, scheduled call times) are NOT
  ranked. They live in Priorities & Commitments and are never weighed against
  other work.
- Funnel principle: work that moves customers OUT of the pipeline ranks above
  work that feeds more IN.
- A step with nothing actionable never appears in the Assistant. No zero rows,
  no "so somebody can see it". Available Work is the map and may show zeros.
- Call hours are 9 am to 6 pm Eastern. Outside them the two call steps are not
  offered at all (still in Available Work).
- Weekends and holidays are deliberately NOT modeled. If someone opens it on a
  Saturday and wants to call, let them. Do not add a rule for this.
- Contact research counts only not-yet-researched customers (13, not 41). The
  tried-and-failed ones are a separate "Retry contact research", lowest priority.
- Research jumps ahead of the calls when the not-yet-researched backlog is above
  25 (`RESEARCH_BACKLOG_LARGE_ABOVE` in `assistant.ts`). Tune that one number.
- Verify and Determination belong to different people (operations vs producer),
  so they never share a list and their relative order does not matter.
- Order now (call hours open): Today's Focus, Verify / Determination, servicing
  access and operations prep, active conversations, calls due, other calls,
  introductory emails, research, research retries. After hours: same with the
  calls removed. Introductory emails sitting below calls and above research is a
  first guess; Bob said build it and tune it against real use.

## Open follow-ups (none started)

1. RETIRE OPERATIONS PREP (own PR, not part of the Assistant work). Bob: carrier
   statement and reprojection no longer matter. Servicing access becomes: pull up
   the signed form, confirm in Everlake that it shows ALL the customer's
   policies, mark complete, and the customer goes straight to determination.
   Findings so far: the stage is derived in `src/lib/projects/review-1035.ts`
   (`deriveStage`, `prepGateSatisfied`, `prep_status`); the gate exists only for
   documents; `POST /api/projects/[id]/review-1035/[customerId]` has a `set_prep`
   action that enforces it; the servicing-access screen navigates to Operations
   Prep on the final confirmation (`ServicingAccessClient.tsx`, and
   `operations_prep_project_id` from `api/stewardship/[id]/route.ts`); the plan
   step, labels (`project-labels.ts`), `projects.ts` ACTIVE_STAGES, and
   `composition.ts` `addProjectActivity('operations_prep', ...)` all reference it.
   NOT VERIFIED: whether the determination screen or save route checks the
   document gate itself, and `composition.ts` (~line 1849) counts failed-review
   retries under the operations_prep activity (untraced; do not orphan it). Do
   NOT delete the work function or anyone's assignments, just stop showing it.
   About 6 customers sit in operations prep today; they would move to
   determination.
2. BAD NUMBER should send the customer back into research instead of just
   marking the number bad. Bob raised it again here. It overlaps the Call-Workflow
   Redesign section above ("didn't connect" branch); handle it there.
3. "Calls due" mixes promised callbacks (a commitment, belongs left, not ranked)
   with automatic cadence retries (ordinary calling work). Decide whether to
   split them so only retries are ranked as calls.
4. Tuning once used for real: the "Next up" cap is 3 (`NEXT_UP_LIMIT` in
   `MyWorkClient.tsx`), so with several late-stage steps both research and calls
   can be hidden from the Assistant; the "or" line only appears when research is
   the top pick. Revisit if that feels wrong.
5. Known small edge: an overqualified (assist) worker with a project-scoped
   assignment sees that step hidden at zero, since only routable responsibilities
   are listed. Rare; ignore unless it comes up.

## Live facts (verified 2026-11-03; re-verify)

- The DEV copy of the Q4 1035 Review project (id `205c934d-c0fc-4047-bda3-2c45347dc4e4`,
  142 customers, 179 policies) had its `sa_status` set to match PRODUCTION:
  9 confirmed, 169 not_on_file, 1 unknown (a Protective Life policy, not an
  Everlake carrier, so it blocks nothing). Done by policy id, 178 rows, dev only.
  A later dev refresh from production resets it, which is fine. Production Verify
  is essentially complete.
- PROD work-function assignments: Angie (operations_prep, research, verify
  primary; outreach support), Dulce and Eunice (outreach primary; the rest
  project-scoped), Bob (determination primary; others project-scoped). Andy,
  Abigail, Ashley, Don, Gabe, Lucas, Nikki, Tyler have NONE, so their Assistant
  is empty. Same capability rules as before, not new.

## Notes for the next session

- The earlier Verify section says ordering "lives in FIXED_WORKFLOW_ORDER, NOT
  the ZEN band". That is still true for the Available Work PLAN order, but the
  Assistant's order now lives in `my-work-assistant.json`.
- Deploy to the preview with `--scope makal-financial-services-llc` if a bare
  `vercel deploy` says "Not authorized" (it was intermittent here too; a retry
  worked).
- Throwaway verification scripts were deleted. The jiti pattern in
  `scripts/run-dd-tests.mjs` loads real modules; `server-only` needs aliasing to
  an empty module to run the composition outside Next.


---
---

# HANDOFF (newest) — Outreach calls: business-day cadence + single ordered call list — SHIPPED TO PRODUCTION

Added 2026-11-04. All of this is COMMITTED, on `development` AND `main` (PR #34
merged, prod deploy Ready), and live at the preview. `development` is in sync
with `main`. No database migrations in any of it. This is step 2's call branch
of Servicing-Agent Capture (the one call list), plus the cadence rule and two
small My Work fixes, done this session with Bob branch-by-branch. Re-verify live
facts before relying on them.

Verification baseline this session: `npx tsc --noEmit` clean, `npm run test:dd`
273/273, `npm run build` clean.

## What shipped (three commits, one earlier policy-card PR)

1. PR #33 (earlier today): My Work Available Work research count shows ONLY
   not-yet-researched customers (the headline excludes researched-unsuccessfully;
   those are the separate "Retry contact research" step). Fixed in
   `direction.ts` (`count: unresolved - unsuccessfulCount`), `work-classes.ts`
   and `MyWorkClient.tsx` (headline = `step.count`, not `unresolvedCount`). ALSO
   in #33: the PolicyCard / ServicingAgentStatus Legos (see the separate policy-
   card note if one exists; the card now shows insured — defaults to "Owner" when
   no separate insured — servicing agent Yes/No/Unknown, coverage status in
   parentheses on the collapsed row, annual premium, rate class; rows tightened
   to ~60% height; order insured, type, carrier, issue date, face, premium, rate,
   cash value).

2. The CADENCE (settled with Bob, now the business rule in
   `src/lib/stewardship/call-cadence.ts`): spacing after each unsuccessful call is
   1, 1, 2, 4 BUSINESS days, then every 6 business days. `EARLY_CALL_SPACING_DAYS`
   was renamed `EARLY_CALL_SPACING_BUSINESS_DAYS = [1,1,2,4]` and the early stage
   now uses `addBusinessDays` (previously calendar days), so WEEKENDS ARE SKIPPED
   THROUGHOUT — an email or call on a Friday is next due Monday, nothing is ever
   due on a weekend. (Bob changed the 3rd-call wait from 3 to 4 days; everything
   else matched.) The intro email counts as the first contact and schedules the
   first call 1 business day later. Precedence unchanged: promised callback >
   employee override > computed cadence. No attempt cap; nonresponsive flag at 7
   is still recommendation-only. ONLY affects calls/emails recorded from now on;
   customers already on a hold keep their stored date.

3. ONE CALL LIST. "Call Other Reachable Customers" is retired as a concept.
   `CallPopulation` is now just `'calls-due'` (the `'available-to-call'` value is
   gone). `callPopulationOf` (`queues.ts`): a customer is owed a call iff
   effectiveQueue === 'ready-to-call' AND not engaged AND (not a future-dated
   callback). Ready-to-Email is email-first (not a call yet); Waiting-for-Response
   is the cadence hold (not callable until promoted). A FUTURE promised callback
   is NOT on the list until its date arrives (it is a commitment). The
   `available-to-call` route/page is now a redirect to `calls-due`; the client was
   renamed `CallsDueClient.tsx` (component `CallsDueClient`). Removed the second
   source/step everywhere: `composition.ts` (one `callsDue` source, derived-
   onboarding `callsDueCount`), `direction.ts` (dropped `outreach:calls-other`),
   `assistant.ts`, `work-classes.ts`, `my-work-assistant.json` (dropped rule r10),
   `types.ts` (POPULATION_META, OpenPopulation), the board route's population
   filter. My Work now shows a single "Make the calls that are due" step.

4. CALL LIST ORDER (new, in the board route `GET /api/stewardship` for the
   `calls-due` population). Pure comparator `compareCallListOrder` in `queues.ts`
   (+ test). Order: (a) due promised callbacks first (commitment), earliest
   first; (b) everyone else by `due_since` OLDEST first. `due_since` = the due
   callback date, else `follow_up_due` (scheduled next-call date), else the
   PROJECT-ENTRY date (`project_customers.added_at`) for a never-contacted
   customer. Because project-entry is always earlier than any email+1-business-day
   date, the NO-EMAIL never-contacted customers naturally lead the list without a
   special rule, and once they generate their own cadence dates everyone merges
   into one age-sorted pool. The route now selects `customer_prereviews.created_at`
   and `project_customers.added_at`; each item carries `due_since` + `is_due_callback`.
   The client preserves server order (no re-sort). SKIPPING is session-only
   (`skipOrder` is component state, resets on mount): it moves a customer to the
   back of THIS session's carousel, never changes their scheduled date or standing
   priority. Leaving to My Work and returning restarts the list in standing order.

5. BUG FIX (same commit as the order, then a follow-up commit): Skip for now did
   nothing on the never-contacted (virtual) customers. A virtual row has id null
   and is keyed `virtual:<customer_id>`; on open it is materialized to a real id,
   but its local row stays virtual, so skipping by the real id matched no row and
   the same customer re-presented (an infinite loop on the no-email tail).
   `reserveNextDirectCandidate` now returns `{ outreachId, customerId }` (was just
   the id); both `CallsDueClient` and `IntroductoryEmailsClient` capture the open
   customer_id in `openCustomerIdRef` at reserve time and use it to key skip and
   advance. IntroductoryEmails had the identical latent bug; fixed too.

## Decisions Bob made this session (business rules)

- Cadence spacing 1,1,2,4 then 6, ALL business days, weekends never due.
- One call list, not two. The reason a customer is owed a call does not change
  the workflow; only the filter that brings them in differs.
- Future promised callbacks are commitments: off the call list until their date.
- First-call definition settled: sending the intro email IS the first contact,
  so almost everyone with an email already has a scheduled call date. The only
  TRUE first calls are no-email customers (phone, no email) routed straight to
  Ready to Call. They lead the list via their project-entry date — Bob's point:
  do not keep re-dialing the same 50 while new names pile at the back.
- First calls do NOT automatically lose to every retry; they compete on age
  (oldest-owed first), which with the project-entry date puts no-email first.
- Skipping is temporary and session-scoped; it is a "not right now," not a
  priority or schedule change.

## Open / next (NOT started)

- Steps 3–5 of Servicing-Agent Capture (authorization form + wet signature,
  carrier confirmation (already built), hand-off to 1035 review). Walk with Bob.
- The "didn't connect" redesign (bad-number branch) is still its own in-flight
  effort — see the Call-Workflow Redesign section above. Bob has raised the
  bad-number-to-research point twice; handle it there.
- Verify (My Work handoff) open follow-ups still stand: retire Operations Prep
  (own PR), the "Next up" cap of 3, etc.
- NOTE for whoever revisits the My Work "calls due mixes callbacks + retries"
  follow-up (item 3 in the My Work section above): the call LIST now keeps due
  callbacks ahead of retries in its order, but they still share the one list; if
  Bob wants callbacks pulled out into Commitments entirely, that is a further
  change.

## Live facts (point-in-time, re-verify)

- Straight DB counts this session (no per-user eligibility/claim filter, so they
  do NOT match any one operator's My Work screen): ~10,159 non-test policies;
  issue_date on 9,983 (176 missing, 172 of them active); coverage_status is dirty
  (Active (Inforce)/Active/active/ACTIVE/Issued all in use — a normalization is a
  candidate cleanup, not done). insured name on 10,110; ~997 differ from
  client_name. A handful of bad-number customers now carry a replacement phone and
  will surface as owed a call — worth a look.


---
---

# HANDOFF (newest) — Stewardship module simplification: Contact Research, People We Can't Call, the Contact Search Lego — ON PREVIEW, NOT IN PRODUCTION

Added 2026-11-04 (later same day as the cadence/call-list section above). Branch
`development`, 11 commits ahead of `main`, ALL live on the shared preview
`https://bobdev.therightpathagency.com` and NONE promoted to production yet.
`development` is in sync with origin. No database migrations in any of it.
Working tree clean except untracked `.kiro/settings/`, `supabase/.temp/`, and the
spec file below. Verification baseline: `npx tsc --noEmit` clean, `npm run
test:dd` 273/273, `npm run build` clean.

The spec for this effort is `.kiro/specs/servicing-agent-capture/people-we-cant-call.md`
(the People We Can't Call branch) — read it. The broader simplification Bob
articulated (below) is NOT yet in a spec; capture it when the next screens are built.

## Bob's module model (the frame for the remaining work)

Stewardship is ONE module whose job is: take a population, get servicing-agent
status, then work the relationship to hand-off. It should DRAIN STAGE BY STAGE to
zero until a new population is pulled in:
1. PREPARATION drains to zero — verify servicing agent (one-time scrub; unknown
   must be researched, yes/not_on_file both just proceed), then find missing
   contact info (search once, found or not it leaves the list), then introductory
   emails.
2. OUTREACH — make the calls that are due; People We Can't Call for the no-phone
   ones (search for a number, else email/postal).
3. ENGAGEMENT — work active conversations once a customer responds.
4. HAND-OFF — process forms / move to determination.
Goal: Preparation reaches zero and stays there until a new population comes in.

## What shipped THIS effort (on preview)

1. POLICY CARD (PR #33, already in production from the earlier session — listed
   in the cadence section above; the Legos `PolicyCard` + `ServicingAgentStatus`).

2. PEOPLE WE CAN'T CALL — a real working screen, the no-phone branch of Outreach.
   - Board population `unable-to-call` added to `GET /api/stewardship` (route.ts):
     active outreach customer, NO usable phone, not engaged, not servicing-access,
     not refused/decided. Counted in `populationCounts`.
   - A standing Outreach sub-step on My Work directly under "Make the calls that
     are due" (`outreach:unable-to-call` in composition.ts `unableToCallRoute` +
     the standing source, direction.ts plan step, work-classes.ts class map). Shows
     even at zero.
   - Screen: `/stewardship/unable-to-call` (page + `UnableToCallClient`, the
     continuous reserve/advance pattern copied from CallsDueClient). Panel is
     `UnableToCallAction` (`panels/`), driven by a new `forceUnableToCall` prop on
     `StewardshipTask`. GATED TWO STEPS: step 1 search (the ContactSearch Lego),
     step 2 (send authorization by email AND postal) stays HIDDEN until the worker
     clicks "Searched — nothing new found" (hard gate so search happens first).
   - THE FORK: a phone found and saved on the Customer Contact card makes
     `detail.customer.phone` truthy; `StewardshipTask` computes
     `unableToCallWithPhone` and flips the panel to the guided CALL flow right
     there (forceCall), so the worker calls on the spot. No silent re-queue.
   - Email/postal reuse `ServicingFormDelivery`; the send records via the standard
     `email-sent` transition and advances.

3. CONTACT SEARCH LEGO — generalized `GatewayLookup` into a reusable search Lego,
   then SPLIT per the Lego discipline:
   - `GatewaySearchSource` (own file) — last name + policy numbers, its cap. Shown
     ONLY when the customer has an Allstate policy number (Bob: no policy = not a
     Gateway customer = nothing to search; the gate lives in ContactSearch).
   - `FastPeopleSearchSource` (own file) — full name + city/state, links to
     fastpeoplesearch.com, its cap. Always shown; works for anyone. (Melissa and
     Whitepages were dropped — Melissa is a data-append tool behind a login,
     Whitepages is premium. Fast People Search found even Vertadean from name +
     "PA" alone.)
   - `ContactSearch` (own file) — the SUBASSEMBLY that composes the sources and
     decides which show (Gateway gated on a policy number). A new lookup site
     later = a new source Lego dropped in here.
   - `contactSearchShared.tsx` — internal shared bits (copy hook, ValueRow, the
     bare-cap SourceHeader, SourceCard); NOT exported as a component.
   - Instructions are the BARE mentoring cap (MentorCapButton/Panel, no label) —
     NOT MentorGuidance (the labeled purple bar). I used the wrong one first; the
     bare cap is the app-wide pattern. Compact: tighter padding, small Copy
     buttons via a new `WorkflowButton size="sm"`.
   - `GatewayLookup.tsx` DELETED; all four call sites (ContactReviewClient,
     ResearchAction, UnableToCallAction, and the contact-review task) use
     ContactSearch now.

4. CONTACT RESEARCH SIMPLIFIED (biggest behavior change, Bob's decision):
   - It is ONE continuous carousel of the NOT-YET-RESEARCHED customers only. No
     lists, no method filter, no "No Usable Contact Information" section, no done
     screen (loops back to the first at the end; shows all-caught-up only when
     genuinely empty).
   - DROPPED the "Include previously unsuccessful research" toggle and its
     re-pass entirely. Searched-empty ("Researched, Next") marks
     `researched_unsuccessfully` and the customer LEAVES for good. The flag stays
     ONLY as a quiet history fact so they never reappear as fresh work. Rationale
     (settled with Bob): the missing detail gets another look at the natural
     moment — when the customer surfaces for a call — so a standing re-research
     list earns nothing. Missing contact info never blocks outreach; a customer
     missing a method is already worked in the outreach queues in parallel.
   - Button is "Researched, Next" / "Skip" via the shared `DoneSkipActions` Lego
     (Bob: two-buttons-on-every-screen is a reused pattern, use the Lego). The
     Next-History-Entry preview is the indicator of what will record
     ("Researched, nothing found (email, phone)" / "Contact updated (phone) ·
     still missing email" / "Contact updated (...)") — see
     `describeContactResearchSelection` in customer-history.ts.

## NEXT UP (agreed order; walk ONE screen at a time with Bob, new chat)

1. BAD-NUMBER SEARCH on the call panel (Piece 2, designed, NOT built). On a
   "number not in service" outcome in `OutreachCallPanel.tsx`, clicking bad
   number should OPEN THE ContactSearch BOX INLINE (go find a better number)
   rather than immediately ejecting. Found + saved -> stays callable, call it.
   "I can't find another number" -> record the bad number, which (BACKEND ALREADY
   DOES THIS) saves the dialed digits to history as unusable and CLEARS
   customers.phone; with no phone the customer now automatically surfaces on
   People We Can't Call (no separate eject-to-research needed — that is just old
   wording; the data already lands them right). Confirmed with Bob: one state
   (People We Can't Call) handles both the has-email and the truly-unreachable
   cases; no distinct "no way to reach at all" treatment. This is a UI change to
   the busiest panel (the record path) — do it carefully, verify the record
   transition and channel gating. `OutreachCallPanel` `badNumber` state is at
   ~line 127, the toggle ~line 564, the record grouping ~line 340.

2. Confirm the stage-drains-to-zero model end to end once bad-number is done:
   Preparation (verify -> research -> intro email) should reach zero and stay
   there until a new population is pulled.

## Still-open, smaller (deferred, not blocking)

- POSTAL = TWO SEPARATE PDFs (letter on letterhead, form on plain paper). Today
  the postal packet is the existing single combined PDF (cover + form) from
  `src/lib/servicing-agent-form.ts` (`buildPostalCoverPage`). Splitting into two
  PDFs is a small generator change, not yet done.
- PRINT-AND-MAIL QUEUE for remote staff with no printer (Dulce). Decision: generate
  the PDFs now; routing a print job to whoever does office mailing is its own
  later branch (who is the handler, real queue vs forward). Bob not worried yet.
- EMAIL WORDING rewrite: the authorization email body is the existing placeholder
  (`saEmailBody` / `saFollowUpEmailBody` in stewardship/shared.tsx). Bob to rewrite;
  do NOT invent final customer wording. Do NOT claim "we tried to call you" for a
  no-phone customer we never called.
- SYSTEM-WIDE PAGE PADDING: Bob floated tightening the light theme globally. I
  tightened at the component level (ContactSearch, the sm Copy button, slimmer
  action buttons) but did NOT touch the `WorkflowPage`/`ActionPanel` page gutters —
  that is a broad change across every light screen; do it deliberately at the
  token/shared-component level if Bob wants it, after he eyeballs the tightened
  components.
- Fast People Search state-only fallback: Bob found name + "PA" (state only, no
  city) works. Could fall back to state-only when no city is on file. Small
  enhancement, not done.

## PROMOTION

Nothing from this effort is in production. When Bob approves, promote the whole
set (the 11 commits: People We Can't Call, the Contact Search Lego split, the
Contact Research simplification, plus the My Work wiring) to `main` via one
focused PR, then apply NO migrations (there are none). dev↔prod currently differ
by these 11 commits.

## Working-rule reminders

- `development` shared; `main` is production (do not touch main except an
  authorized focused PR). Deploy to preview: `vercel deploy --force --scope
  makal-financial-services-llc` -> `vercel alias set <url>
  bobdev.therightpathagency.com --scope makal-financial-services-llc` -> `vercel
  inspect`. The `vercel deploy` URL capture occasionally printed a transient null
  in PowerShell; just re-run deploy+alias and it points correctly.
- POWERSHELL GOTCHA: the project path has `[id]` in it. `Get-Content`/`Set-Content`
  treat `[id]` as a glob and FAIL ("does not exist ... or filtered"); use
  `-LiteralPath`. The grep/read/edit tools are fine; this only bites raw PS file cmdlets.
- supabase MCP: `supabase-development` (read/write) and `supabase-prod-readonly`
  (read only). This feature is DEV-only, so verify counts against DEV, not prod.
- Live DEV fact (re-verify): Q4 1035 Review project `205c934d-...`, 142 members;
  13 have no phone — 12 in research-needed WITH an email (the People We Can't Call
  population), 1 (Vertadean Butler) with no phone, no email, no address (true dead
  end; stays in Contact Research, not on People We Can't Call).

---
---

# HANDOFF - Other-specialist restriction: SHIPPED TO PRODUCTION (2 follow-ups open)

2026-11-05. PR #35 merged to main (merge 26d693f); Vercel production deploy
dpl_3j6UYntvq9U2DVfBdn59cD4nps2c Ready on www.therightpathagency.com. Prod DB
migration `20261201000001` applied by Bob via SQL editor + ledger row (prod
ledger 124, max 20261201000001). development merged with main (in sync).
UPDATE 2026-11-06: four statuses now (unknown, clear, life_authorized,
hands_off). life_authorized and hands_off both require a named specialist; only
hands_off restricts. The specialist chip shows read-only on the customer card
(`customers/[id]`). Shipped to dev and prod (PR #37). Prod data was populated
by hand (68 life_authorized, 144 hands_off, 11,371 unknown; verified live).
There is NO picker/save route for the status yet: it is set in the database
only. Build one if staff need to edit it.
Rule module: `src/lib/customers/other-specialist.ts`.

Open follow-ups (delete this section when all are settled):
0. Prod ledger lacks `20261202000001` (the life_authorized migration; schema is
   already live in prod, the file is an idempotent no-op). The prod workflow
   run failed at dry-run: the `Production` GitHub Environment has no
   `SUPABASE_DB_URL_PRODUCTION` secret (nothing applied). A repo owner/admin
   must add it, then re-run the workflow (target=production), or Bob records
   the ledger row via SQL editor as before. Deploy note: one `vercel deploy`
   returned "Not authorized" on 2026-11-06 and did not repeat (the CLI default
   scope is already the Makal team, so no `--scope` is needed). Cause unknown;
   if it recurs, retry once, then check `vercel whoami` / re-login.
1. ANDY'S premium-mode migration: main now carries it as
   `20261130000002_premium_mode_modal_factor.sql` (renamed only; content
   unchanged). Prod has his column + values but NO ledger row and NO column
   comment. Deliberately left for Andy (Bob's call). Until reconciled, an
   automated prod `db push` would try to apply it (harmless: idempotent).
2. My Projects card total excludes hands-off members (e.g. 142 -> 141) while
   memberships stay intact. Bob to decide whether the card should show all
   members.

Not exercised on production yet: no staff work traffic since deploy (after
hours). The same code ran against the identical schema on development.
Production GitHub Environment still has no reviewer rule and no DB secret;
production migrations remain a SQL-editor step.
---
# HANDOFF (newest) - Schedule Appointments (1035 Step 4) + the review process to build next
Added 2026-12-18. On `development` and the bobdev preview. NOT in production. Re-verify live state before relying on it.
## Built
- Reusable pieces: `AppointmentFields` + `useAppointmentDraft`, `ScheduleAppointmentPanel` (src/components/workflow), `bookAppointment` (src/lib/calendar/book-appointment.ts, wraps POST /api/calendar/appointments). Not 1035-specific.
- Workbench `/schedule-appointments` (3 columns, shared queue, work reservation key `schedule_appointment`). Work source adapter: `src/lib/appointments/requests.ts` (today only `project_customer_review`). Outcome route: `POST /api/schedule-appointments/[sourceType]/[sourceId]` (booked, call_later, not_reached, declined).
- Capability `schedule_appointment` (migration 20261219000001): primary Angie, Dulce; support Gabe, Nikki, Eunice, Bob. My Work card "Schedule appointments".
- 1035: a Candidate now appears in the queue. Scheduled is DERIVED from a live calendar_blocks row (source_type project_customer_review, source_id = project_customer_reviews.id); cancelled/missed puts the customer back. Columns added to project_customer_reviews: schedule_attempts, schedule_last_attempt_at, schedule_next_attempt_on, schedule_declined_at. Declined returns the decision to Bob (Review1035Client: Send back to scheduling / Not a candidate after all; PATCH action reopen_scheduling).
- Verified on DEV: loader against real data for booked / cancelled / retry-held / declined / waiting. NOT verified: clicking through the screens, the POST outcome route end to end (read, type-checked, linted), the .ics download.
- DEV test data: John La Bar is marked Candidate in dev (Q4 1035 Review) so the queue has one item.
## Not done / next
- The review process itself: the existing /reviews screens are Andy's dark "wall of data" form (policy_reviews). Bob wants a light workflow built for how a person runs a review. Appointment booking already carries source_type/source_id so the review can attach to the booked block.
- QuoteFollowUpPanel still has its own inline appointment picker; could adopt AppointmentFields later (not changed).
- A producer with no time_zone: appointment shows on customer's clock only.
- Promote to production by focused PR into main, then run the migrations workflow with target production.

## Schedule Appointments walkthrough (2026-12-18), status
- DONE on dev + preview: pop-up font (SearchSelect portal), coaching wording, stacked outcome buttons, decline label from host ("Doesn't want a review"), redundant help text removed, 60-minute default for reviews, no producer preselected.
- DONE on dev: producers.company_role (producer|support|management) + producers.is_money_manager_licensed, roster seeded by name (migration 20261219000002). "With" list = ZEN rule src/rules/appointment-eligibility.json (life_review: active producer + life license). Dev result: Andy, Ashley, Bob, Lucas, Tyler.
- NOT in production yet. Both migrations (20261219000001, 20261219000002) go with the focused PR, then the migrations workflow target=production. Kevin Dickey exists only in prod; the roster covers him.
- OPEN: a way to edit role and licenses (Team screen is Andy's dark screen; he edited it 2026-11-21, so coordinate). Lucas: mark inactive after Jan 1 (removes him from the With list). Next feature ideas from Bob: discovery questions on the call once reached; training-based eligibility (e.g. Angie or Dulce taking reviews) = a new row in the eligibility rule plus a fact for it.
- Email (2026-12-18): every LIGHT-screen email now goes through one piece: PreparedEmail model + customerEmail() + openPreparedEmail() (src/lib/email/prepared-email.ts), PreparedEmailButton / EmailRecipients Lego, and the copy rule loader loadEmailCopies (src/lib/email/email-copies.ts: LSP from policy/case agent or case lsp_email, agency contact + manager email). Used by: follow-up email (servicing call + scheduling), authorization-form email (incl. introductory emails), carrier email (no copies). NOT converted: Andy's dark screens (cases, referrals, scorecard) still build their own mailto links. Dev data: 2 of 142 Q4 1035 customers have copies on file.

- SHIPPED TO PRODUCTION 2026-12-19 09:42 CT: PR #45 (merge 8ae3d22), Vercel dpl right-path-agency-system-3trzpojxq. Migrations 20261218000001, 20261219000001, 20261219000002 applied to prod from this machine (CLI linked to prod, dry run first, Bob's explicit go; the GitHub production workflow has no SUPABASE_DB_URL_PRODUCTION secret and no reviewer gate). Verified prod roster, schedule_appointment routing, 4 schedule columns. main == development. CLI relinked to dev.

---
# HANDOFF — Light-screen workflow review (servicing-agent capture), updated 2026-12-21
Bob is walking the servicing-agent capture workflow one screen at a time, A/B style, and shipping
the winner. Re-verify live state before relying on anything here.

## Done and in production
- Prep stage: Verify Servicing Agent (PR #47), Find Missing Contact Information (PR #48), Send
  Introductory Emails (PR #50). Screen visit log (PR #49) is live in production: rows since
  2026-12-20 (22 visits, 2 people on 2026-12-21), so usage data is now accumulating.
- Make the Calls That Are Due (PR #51, merged 2026-12-21, production Ready, main == development):
  OutreachCallPanel is now one step at a time with the StepTrail Lego (Version A, the toggle and
  the CallLayout context were removed). Every screen using the outreach call panel gets it.
  - Reached outcomes: "Yes, they agreed to let us be servicing agent" / "No, they decided not to
    agree" / "Later: call them back at a time or date" / "They want to discuss something else".
  - "Something else" books an appointment with anyone on the life review list, downloads the
    invite, opens a prepared Outlook email to the producer (caller attaches the invite), and
    records a callback the day after the appointment so calls pause until then.
  - Amber AddNotesReminder above each finish button; no "To:" lines; short attach note; no
    system-explanation text under buttons; history records callback time as given (with year),
    never "Next call scheduled"; the preview matches what is saved.
  - The whole standard is in memory reached-call-four-outcomes-and-producer-booking. Reuse it on
    every call screen (follow-ups, referrals, scheduling).
  - Run-through 2026-12-21 on dev as Dulce: all nine paths recorded for real, then restored from a
    snapshot (method in memory screen-version-ab-toggle-and-demo-data).

## NEXT (Bob to pick in the new chat)
- Continue the walk-through with the step after the calls: the authorization form chase
  (Waiting for Form follow-ups), then carrier submission/confirmation. Same pattern: VersionToggle
  + Version B on the color vocabulary, browser-test as Dulce, ship the winner.
- Bring other call screens to the new call standard. Schedule Appointments
  (ScheduleAppointmentPanel, /schedule-appointments) still has its own three outcomes
  (booked / later / declined) and no step trail.

## Open decisions for Bob (none started)
- Notes are a reminder only. Offered: make a note required on "decided not to agree" and on a Later
  callback set to Any time.
- The Divert step headline is "Make sure to add additional notes."; the others say "Please add any
  additional notes before you move on." Offered to use one wording everywhere.
- ~19 open stewardship rows in PRODUCTION belong to customers we already serve (12 in
  ready-to-email). Screens hide them; nobody has closed them.
- BLUE INFO BOXES: OperationalTag tone="info" (6 places: MyWorkClient, Review1035Client,
  StewardshipClient, ReadyToEmailAction, ResearchAction, UnableToCallAction). Bob dislikes blue;
  "keep an eye on it, come back later". One tone change fixes all six.
- "Find Missing Phone Numbers" (/stewardship/unable-to-call): possibly unused. Decide once the
  screen visit log has a few weeks of data (/admin/screen-usage).

## Notes
- HistoryNotesField stays amber on purpose. Color vocabulary and CopyField rule:
  .kiro/steering/workflow-visual-rules.md.
- Possible flake: Find Missing Contact Information once showed "complete" on a first local load
  with customers waiting (ref read during render in ContactReviewClient.tsx). Did not reproduce.
- Dev demo data: project "DEMO: Verify Servicing Agent" with five Demo-Sample customers
  (scripts/demo-data/verify-servicing-agent.sql). Dulce test login password is "password".
- Production migrations: none were needed for PR #51. When needed, follow memory
  prod-migrations-actual-path (CLI linked to prod, dry run, push, relink to dev).
## Customer Interaction (2026-12-21): Version B won, shipping to production
- One layout only (A deleted, toggle removed). Opens on the customer who has waited longest (due follow-ups first, longest-overdue leading), dropdown "Customer Interaction (N)" to pick another, Find a customer beside it. No list screen.
- Panel is one step at a time: What do you need to record? -> They contacted us / We replied / Send the form / Set a follow-up date / Followed up on the signature (only when waiting on the form) / Signed form came back / They declined. 40/30/30 columns.
- History note lives in the history column (HistoryNotesField) with the AddNotesReminder above each commit. Note REQUIRED for contacted, replied, follow-up, signature chase, declined; reminder only for form send and signed form (Bob's call, after I challenged "require everywhere").
- Follow-up and signature chase use CallbackPrecisionFields (date or recurring days; exact time = calendar appointment + .ics; bands; any time). History says the time as given.
- Signed form came back -> opens /stewardship/servicing-access?item_id=<id> on that same customer (Bob: never stop between steps).
- "Mark follow-up done" removed (Bob: can't mark it without saying what we did).
- One name everywhere: "Customer Interaction" (My Work class, step "Work customer interactions", screen, dropdown, panel).
- Open: Servicing Access screen not yet given the light-screen treatment (even columns, old mentoring). Next screen to walk.
## Servicing Access split (2026-12-21, on preview, NOT in production)
- Two screens, two My Work steps: Receive Signed Forms (/stewardship/servicing-access, key outreach:servicing-access: save form, email carrier) and Confirm with the Carrier (/stewardship/confirm-with-carrier, key outreach:carrier-confirmation: 'Does <carrier> show we are the servicing agent?' Yes, confirmed / Not yet: I followed up / They need a correction). One client (ServicingAccessClient, stage prop) and one panel (ServicingAccessAction, stage prop). Carrier count = corrections + carrier follow-ups due; waiting ones stay pickable in the dropdown.
- A/B toggle on both pages: A = ServicingAccessActionClassic (copy of the production panel). Promote B like the other screens when Bob picks it.
- Open: no carrier email address on file (all Lincoln Benefit Life); Bob to supply, store on carriers table (Andy's) as its own change.
