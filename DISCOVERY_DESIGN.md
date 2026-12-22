# Discovery: design for review

Status: DRAFT v2 (revised after an independent review). No migration has been
written and nothing is built. Verify against the live schema before building;
this is orientation, not authority.

## What this is for

Triage (and later any producer or review) records a short, structured "light
discovery" on a person and an inquiry, so the next person starts a conversation
knowing what the customer wants, instead of re-reading free-text notes. It is
the triage nurse's handoff: facts and what the customer said, not advice.

## Step 0: close the existing health-data exposure (own migration, do first)

Verified in production (Postgres 17.6):
- The `authenticated` and `anon` database roles hold SELECT on every column of
  `customers`, including `tobacco_use`, `height_ft`, `height_in`, `weight_lbs`,
  `health_notes` and `fact_finder`.
- `customers_agency_select` lets a logged-in agency user read their own agency's
  customers (`agency_id = jwt_agency_id()`).
- `customers.fact_finder` is on 68 customers, 42 of them with an agency, and 66
  have a Social Security number value stored in it. An agency login that queries
  the database API directly (not through our screens) can read those rows.
  Our portal screens select only first and last name, so nothing in our own UI
  shows it. This is a permissions gap, not a known leak.

Fix, as its own reviewed migration, before or alongside discovery:
- Revoke table-level SELECT on `customers` from `anon` and `authenticated`, then
  grant column-level SELECT back on only the columns an agency login needs.
- Before applying, find every session-client (RLS) read of `customers` in the
  code. The portal paths checked so far read names only; the audit must cover all.
  Internal screens use the service-role client and are unaffected.
- Apply to development first, exercise the portal and referral flows, then
  production through the reviewer-gated workflow.
- Dropping the legacy columns can wait. Protecting them cannot.

Also noted, out of scope here: the `authenticated` role holds TRUNCATE on several
tables (RLS does not govern TRUNCATE). The database API cannot issue TRUNCATE, so
this is hygiene, not an open path. Worth a separate cleanup.

## Principles

1. Every fact we will search, count or report on is a real, typed column.
   Discovery attributes are known, bounded and frequently queried, which makes
   typed columns the clearer choice. (Postgres can constrain and index JSON, but
   it keeps no value statistics inside it and it is harder to read and enforce.)
2. Lists the business edits (reasons) are rows in a lookup table.
3. Two different actions, never mixed. "Record new information" (they were 240
   lbs, now 190) inserts a new dated row and keeps the old one. "Correct this
   entry" (I typed 240, it is really 260) edits that row in place and stamps who
   and when. A correction never creates history; new information always does.
4. Facts that apply to one kind of discovery live in a small table for that kind,
   with the database enforcing that the kind matches.
5. All discovery tables are server-only and revoked from every browser role.
6. A fact has one authoritative home. Current values are read from the record
   that owns them; a value is copied only when we need "what we relied on then"
   (see 1035).
7. Authorization is enforced in server code on every read, write and correction,
   because the service-role client bypasses row-level security.

## Where each kind of fact lives

| Kind | Examples | Home |
|---|---|---|
| Identity (stable) | Name, date of birth, gender, contact preferences | `customers` (unchanged) |
| About the person, changes over time | Tobacco, last use, health rating, height, weight | `person_health_observations` (new, dated rows) |
| About this inquiry | Reasons, what they asked for, deadline, coverage today | `case_discovery` (new) |
| Specific to one kind | 1035 facts, mortgage facts | `case_discovery_1035`, `case_discovery_mortgage` (new) |
| Already recorded elsewhere | Issue date, cash value, insured age | `service_policies`, `customers` |

A person is a `customers` row. A spouse or child gets a lightweight customer row
when discovery is taken for them (the existing household-contact promote route
does this). `case_household_members` is not touched in this build.

Overlaps that already exist, and how they differ (so one fact is not kept twice):
- Requested coverage (`case_discovery`) is not quoted coverage (`cases.face_amount`,
  `quoted_*`, `quote_notes`, `exchange_*` on cases belong to the producer's quote).
- `customers` health columns, `customers.fact_finder` and `case_household_members`
  health fields are legacy. New health facts are written only to the observations
  table once it is authoritative. Readers show the newest observation, else the
  legacy value. Legacy columns are retired in a later, deliberate change.
- `policy_reviews` has its own tobacco and reclassification fields; untouched.

## Tables

All ids are `uuid`. All times are `timestamptz`. `text` + CHECK for small closed
sets (matches `customer_notes_section_check`). Money is `numeric(12,2)`.
Nullable means "not asked". Where the customer's answer was "not sure", the set
includes an explicit `unsure`, so "not asked" and "not sure" stay different.
All foreign keys are `ON DELETE RESTRICT`. Nothing cascades.

### discovery_reason_types (lookup)
`code` text primary key, `label` text not null (non-empty), `sort_order` integer
not null, `is_active` boolean not null default true.
Seed: mortgage_protection, income_replacement, family_protection,
underage_children, business, collateral, cash_value_growth, final_expenses,
college_funding, inheritance, retirement_income, other_debt, wants_to_know_cost,
not_sure.

### case_discovery (one row per person covered, per case, per conversation)
- `id` primary key; `client_request_id` uuid not null, unique (created by the
  screen when it opens; a double-click or retry cannot save twice)
- `case_id` -> `cases` not null; `covered_customer_id` -> `customers` not null
- `relationship_to_referred` not null check in (self, spouse, child, business, other)
- `kind` not null check in (general_life, policy_review_1035). `kind` only picks
  the question set. It is not the product and not the purpose.
- `product_interest` check in (term, permanent, either, unsure), nullable
- `taken_at` not null, `created_at` not null, `author_id` not null (stable user id),
  `author_name` not null, `source` not null check in (triage_call, producer_call, intake, other)
- `has_employer_coverage` and `has_individual_coverage`, each check in
  (yes, no, unsure), nullable. A person can have both.
- `working_with_other_advisor` boolean (null = not asked)
- `deadline_date`, `deadline_note`
- `in_own_words` text, `notes` text
- `coverage_amount_requested` numeric(12,2) check > 0; `monthly_budget` check >= 0;
  `term_years_requested` integer check between 1 and 60
- `edited_at`, `edited_by_id`: both set or both null (check)
- `unique (id, covered_customer_id)` and `unique (id, kind)` (targets for the
  composite keys below)
- Corrections to reasons or to a kind table also stamp `edited_at` / `edited_by_id`
  on this parent row.
- `covered_customer_id` and `case_id` cannot be changed after insert (trigger).
Indexes: `(case_id, covered_customer_id, taken_at desc)`,
`(covered_customer_id, taken_at desc)`.

### case_discovery_reasons
`discovery_id` -> `case_discovery`, `reason_code` -> `discovery_reason_types`,
primary key on both. Index `(reason_code, discovery_id)`.

### person_health_observations (new information = new row; correction = edit)
- `id`, `client_request_id` uuid unique, `customer_id` not null,
  `discovery_id` nullable. Composite foreign key
  `(discovery_id, customer_id)` -> `case_discovery(id, covered_customer_id)`, so an
  observation can never point at another person's discovery.
- `observed_on` date not null (when it was true), `recorded_at` timestamptz not
  null (when we wrote it, never changed), `author_id` not null, `author_name`
  not null, `source` not null, `edited_at` / `edited_by_id` (both or neither)
- `tobacco_status` check in (never, former, current, unsure), `tobacco_last_used`
  date. Checks: last use requires a status; status `never` allows no last-use
  date; last use cannot be after `observed_on`.
- `health_rating` check in (good, fair, poor, unsure)
- `height_in` check between 12 and 96; `weight_lb` check between 3 and 800
  (children included)
- `notes` text
- `customer_id` cannot be changed after insert (trigger).
Indexes: `(customer_id, observed_on desc, recorded_at desc)`, `(discovery_id)`.

**Current picture is computed per attribute, not from the latest row.** A row
that records only a new weight must not erase the tobacco answer from before.
A view (`person_current_health`) takes, for each person and each attribute group,
the newest row where that group has an answer, ordered by `observed_on desc,
recorded_at desc, id desc`. Groups: tobacco (status and last use together),
health rating, height, weight. Each current value also exposes the date it was
last reported. An answer is never copied forward into a new row, because that
would falsely say it was reconfirmed. A backdated entry sorts by `observed_on`
and so cannot displace a newer fact.

### case_discovery_1035
`discovery_id` primary key; `kind` fixed to `policy_review_1035` and
`(discovery_id, kind)` -> `case_discovery(id, kind)`, so the database refuses a
1035 row on any other kind of discovery. `policy_id` -> `service_policies`
(nullable; index on it), `why_reviewing` text, `has_policy_loans` check in
(yes, no, unsure), `health_since_issue` check in (better, same, worse, unsure),
`tobacco_changed_since_issue` check in (yes, no, unsure),
`cash_value_seen numeric(12,2)`, `cash_value_as_of date` (the value and date we
relied on, copied once, because the policy's cash value is overwritten over time).
Issue date and insured age are read live; age is computed as of the discovery date.
Do not assume the policy owner is the insured: the server checks the covered
person against the policy's insured (`insured_customer_id`, else the owner when
`owner_is_insured`). Only 9 of 10,234 policies carry `insured_customer_id`, so
this is a server rule, not a database key.
One policy per discovery (working assumption for triage). If several policies
are discussed, the upgrade is a small child table of policies, not duplicate
discoveries. Not built now.

### case_discovery_mortgage
`discovery_id` primary key, `reason_code` fixed to `mortgage_protection`, and
`(discovery_id, reason_code)` -> `case_discovery_reasons`, so mortgage details
can exist only while that reason is selected. `mortgage_balance` check >= 0,
`years_remaining` check >= 0, `closing_date`, `lender_required` boolean.

Business and children questions get their own tables when we ask them. Not before.

## Security
- Every new table: RLS on, no policies, and `REVOKE ALL` from `PUBLIC`, `anon`
  and `authenticated` (so grants, not only policies, close it).
- Every discovery route: `requireInternalAdmin` (src/lib/stewardship/auth.ts) on
  read, write and correction; author and editor ids come from the verified
  session on the server, never the request body. Right Path is single-tenant and
  every internal user is staff, so there is no per-customer access list.
- Free text can carry health detail too (`in_own_words`, `notes`,
  `why_reviewing`, `health_since_issue`). The whole discovery capability is
  treated as protected, not only the observations table. Other screens and the
  portal receive only an explicit safe field list.
- Never in application logs, error reports, exports or search results. Development
  data containing real health text is not shared outside the dev database.

## Deletion, merge, test data
- No cascading deletes. A customer or case with discovery rows cannot be deleted
  until those rows are dealt with deliberately.
- The case merge (`/api/cases/[id]/merge`) and customer merge
  (`/api/customers/[id]/merge`) must repoint `case_discovery.case_id`,
  `case_discovery.covered_customer_id` and `person_health_observations.customer_id`
  to the surviving record, or the merge fails.
- Test records are identified by `is_test` on the case or customer. Test cleanup
  deletes the test discovery rows first.
- A legal or customer removal request is handled one case at a time.

## Rollout
- One idempotent forward-only migration through `supabase migration new`,
  committed with the code that needs it; development first, production by the
  reviewer-gated workflow. Step 0 is a separate migration.
- No existing data is moved or deleted.
- Scope: discovery requires a case in this release. Policy reviews do not always
  produce a case (`policy_reviews.resulting_case_id` is nullable). When review
  discovery is added, the link is a nullable `policy_review_id` with a check that
  exactly one parent is present. Not built now.
- Four older tables have 0 rows and 0 code references: `households`, `policies`,
  `reviews`, `life_events`. Not touched; candidates to retire with Bob's yes.

## Reporting rule
"Currently uses tobacco" must read the newest tobacco answer per person first
(the view), then filter to `current`. Filtering raw rows to `current` returns
former smokers too.

## What JSON is still fine for
Raw copies that are only stored and shown back, never searched or reported on,
such as `intake_raw.raw_data` and `gdc_records.raw_row`.

## Decisions (Bob, settled)
1. Correcting vs new information: principle 3.
2. Compliance for unlicensed staff: not needed; everyone doing discovery is licensed.
3. Retention: keep everything, no purge job. The only deletions are an individual
   legal or customer removal request, handled case by case. Legal retention
   rules are not independently verified.

## Review log
Independent review (ChatGPT, supplied by Bob) accepted: per-attribute current
picture; Step 0 exposure (confirmed, and worse via fact_finder SSNs); grants
revoked on new tables; composite keys; `edited_by_id`; `kind` split from product
and purpose; two coverage answers; constraints; idempotency key; subtype
enforcement; deletion and merge rules; cash-value snapshot; index changes; the
review-versus-case limitation; JSON wording.
Declined: a per-customer access list (single tenant, all staff are admin);
linking discovery to `case_touches` (adds coupling, no current need); a
multi-policy 1035 table now (documented upgrade path); changing the retention
decision (Bob's call, kept).

## Verification (sources)
- Heap, "When To Avoid JSONB In A PostgreSQL Schema": no statistics inside JSON;
  a measured query ran about 2000x slower than plain columns.
  https://www.heap.io/blog/when-to-avoid-jsonb-in-a-postgresql-schema
- EnterpriseDB, "PostgreSQL anti-patterns: Unnecessary json/hstore dynamic
  columns": JSON as a first choice recreates EAV problems.
  https://www.enterprisedb.com/blog/postgresql-anti-patterns-unnecessary-jsonhstore-dynamic-columns
- PostgreSQL documentation: JSON types
  https://www.postgresql.org/docs/current/datatype-json.html ; constraints
  https://www.postgresql.org/docs/17/ddl-constraints.html ; row security
  https://www.postgresql.org/docs/17/ddl-rowsecurity.html
- Live production checks: column privileges on `customers`, RLS policies, grant
  lists, `fact_finder` contents (key names and presence only, no values read),
  policy insured coverage (9 of 10,234).
