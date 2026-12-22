/**
 * Discovery data access (server only). Every function here assumes the CALLER
 * already proved the user is an internal admin (requireInternalAdmin); this
 * module uses the service-role client, which bypasses row-level security.
 *
 * Writes are idempotent where a retry could otherwise duplicate: the screen
 * sends a client_request_id, and a repeat of the same request finds the row it
 * already made and finishes any missing pieces instead of saving twice.
 *
 * Health text is never logged. A failed write logs the database error code and
 * constraint name only (the full error can echo the row), and the caller gets a
 * plain message.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ageOn,
  suggestKind,
  suggestReasons,
  type CurrentHealth,
  type DiscoveryCreate,
  type DiscoveryPayload,
  type HealthFacts,
  type ObservationCreate,
} from './rules'
import { OTHER_PERSON_RELATIONSHIPS, type DiscoveryKind } from './options'
import { normalizeNameInput } from '../contact-input'

export class DiscoveryError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

type Db = SupabaseClient

interface PgError {
  code?: string
  message?: string
}

function fail(what: string, error: PgError | null | undefined): never {
  // Code and constraint name only: the full message can contain the row.
  const constraint = /constraint "([^"]+)"/.exec(error?.message ?? '')?.[1] ?? ''
  console.error(`[discovery] ${what} failed`, error?.code ?? '', constraint)
  throw new DiscoveryError(`Could not save (${what}). Nothing was lost; try again.`, 500)
}

export function isUniqueViolation(error: PgError | null | undefined): boolean {
  return error?.code === '23505'
}

// ─── Who is doing this ───────────────────────────────────────────────────────

export async function resolveAuthorName(db: Db, userId: string, email: string | null): Promise<string> {
  const { data } = await db.from('staff_profiles').select('display_name').eq('id', userId).maybeSingle()
  const name = (data?.display_name as string | undefined)?.trim()
  return name || email?.split('@')[0] || 'Staff'
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export interface ReasonType {
  code: string
  label: string
  display_group: string
}

export interface ObservationRow {
  id: string
  discovery_id: string | null
  observed_on: string
  recorded_at: string
  author_name: string
  source: string
  edited_at: string | null
  tobacco_status: string | null
  tobacco_last_used: string | null
  health_rating: string | null
  height_in: number | null
  weight_lb: number | null
  notes: string | null
}

export interface DiscoveryRow {
  id: string
  case_id: string
  kind: DiscoveryKind
  product_interest: string | null
  taken_at: string
  author_name: string
  source: string
  has_employer_coverage: string | null
  has_individual_coverage: string | null
  working_with_other_advisor: boolean | null
  deadline_date: string | null
  deadline_note: string | null
  in_own_words: string | null
  notes: string | null
  coverage_amount_requested: number | null
  monthly_budget: number | null
  term_years_requested: number | null
  edited_at: string | null
  reasons: string[]
  children: { youngest_child_age: number | null } | null
  mortgage: {
    mortgage_balance: number | null
    years_remaining: number | null
    closing_date: string | null
    lender_required: boolean | null
  } | null
  review_1035: {
    policy_id: string | null
    why_reviewing: string | null
    has_policy_loans: string | null
    health_since_issue: string | null
    tobacco_changed_since_issue: string | null
    cash_value_seen: number | null
    cash_value_as_of: string | null
  } | null
}

export interface PolicyChoice {
  id: string
  label: string
  carrier: string | null
  product_type: string | null
  issue_date: string | null
  cash_value_amount: number | null
  cash_value_as_of: string | null
  /** Whether this person is the insured (the only policies we let discovery attach to). */
  insured_matches: boolean
}

/** Someone a discovery can be taken for: the referred person, or a member of their household. */
export interface PersonChoice {
  id: string
  first_name: string
  last_name: string
  /** Null for the referred person, and for a household member nobody has taken a discovery for yet. */
  relationship: string | null
  is_referred: boolean
}

export interface DiscoveryContext {
  case: {
    id: string
    internal_status: string
    lead_source: string | null
    referral_notes: string | null
    customer_id: string
  }
  /** The person this context is about: the referred person unless another was asked for. */
  customer: { id: string; first_name: string; last_name: string; age: number | null }
  /** The referred person first, then the rest of their household. */
  people: PersonChoice[]
  reasons: ReasonType[]
  suggested_kind: DiscoveryKind
  suggested_reasons: string[]
  discoveries: DiscoveryRow[]
  observations: ObservationRow[]
  current: CurrentHealth | null
  /** Older customer-record answers, shown only when there is no observation. */
  legacy: { tobacco_status: string | null; height_in: number | null; weight_lb: number | null } | null
  policies: PolicyChoice[]
}

function legacyTobacco(value: string | null): string | null {
  if (value == null || value === '') return null
  return value === 'none' ? 'never' : 'current'
}

interface HouseholdMember {
  id: string
  first_name: string
  last_name: string
}

/** The referred person and everyone linked to them in the same household group. */
async function householdOf(db: Db, referredId: string): Promise<{ groupId: string | null; members: HouseholdMember[] }> {
  const { data: me, error } = await db
    .from('customers')
    .select('id, first_name, last_name, customer_group_id')
    .eq('id', referredId)
    .maybeSingle()
  if (error) fail('read household', error)
  if (!me) throw new DiscoveryError('That customer was not found.', 404)
  const groupId = (me.customer_group_id as string | null) ?? null
  const members: HouseholdMember[] = [me as HouseholdMember]
  if (groupId) {
    const { data: others, error: oErr } = await db
      .from('customers')
      .select('id, first_name, last_name')
      .eq('customer_group_id', groupId)
      .eq('is_test', false)
      .neq('id', referredId)
      .order('created_at')
      .limit(20)
    if (oErr) fail('read household', oErr)
    members.push(...((others ?? []) as HouseholdMember[]))
  }
  return { groupId, members }
}

export async function loadContext(
  db: Db,
  caseId: string,
  today: string,
  requestedCustomerId: string | null = null,
): Promise<DiscoveryContext> {
  const { data: c, error: cErr } = await db
    .from('cases')
    .select('id, internal_status, lead_source, notes, customer_id')
    .eq('id', caseId)
    .eq('is_test', false)
    .maybeSingle()
  if (cErr) fail('read case', cErr)
  if (!c || !c.customer_id) throw new DiscoveryError('That referral was not found.', 404)

  const referredId = c.customer_id as string
  const household = await householdOf(db, referredId)
  // The discovery is about the referred person unless a member of the same household was asked for.
  if (requestedCustomerId && !household.members.some((m) => m.id === requestedCustomerId)) {
    throw new DiscoveryError('That person is not in this household.', 400)
  }
  const customerId = requestedCustomerId ?? referredId

  const [custRes, reasonsRes, discRes, obsRes, curRes, polRes] = await Promise.all([
    db
      .from('customers')
      .select('id, first_name, last_name, date_of_birth, tobacco_use, height_ft, height_in, weight_lbs')
      .eq('id', customerId)
      .maybeSingle(),
    db
      .from('discovery_reason_types')
      .select('code, label, display_group')
      .eq('is_active', true)
      .order('sort_order'),
    db
      .from('case_discovery')
      .select(
        'id, case_id, kind, product_interest, taken_at, author_name, source, has_employer_coverage, has_individual_coverage, working_with_other_advisor, deadline_date, deadline_note, in_own_words, notes, coverage_amount_requested, monthly_budget, term_years_requested, edited_at, case_discovery_reasons ( reason_code ), case_discovery_1035 ( policy_id, why_reviewing, has_policy_loans, health_since_issue, tobacco_changed_since_issue, cash_value_seen, cash_value_as_of )',
      )
      .eq('case_id', caseId)
      .eq('covered_customer_id', customerId)
      .order('taken_at', { ascending: false }),
    db
      .from('person_health_observations')
      .select(
        'id, discovery_id, observed_on, recorded_at, author_name, source, edited_at, tobacco_status, tobacco_last_used, health_rating, height_in, weight_lb, notes',
      )
      .eq('customer_id', customerId)
      .order('observed_on', { ascending: false })
      .order('recorded_at', { ascending: false }),
    db.from('person_current_health').select('*').eq('customer_id', customerId).maybeSingle(),
    db
      .from('service_policies')
      .select(
        'id, policy_number, carrier, product_type, issue_date, cash_value_amount, cash_value_as_of_date, customer_id, insured_customer_id, owner_is_insured',
      )
      .eq('customer_id', customerId)
      .eq('is_test', false)
      .order('issue_date', { ascending: false })
      .limit(50),
  ])
  if (custRes.error) fail('read customer', custRes.error)
  if (reasonsRes.error) fail('read reasons', reasonsRes.error)
  if (discRes.error) fail('read discoveries', discRes.error)
  if (obsRes.error) fail('read observations', obsRes.error)
  if (curRes.error) fail('read current health', curRes.error)
  if (polRes.error) fail('read policies', polRes.error)
  const cust = custRes.data
  if (!cust) throw new DiscoveryError('That customer was not found.', 404)

  // Mortgage details hang off the discovery's reason (a composite key to the
  // reasons table), not off the discovery itself, so they are read separately.
  const discoveryIds = (discRes.data ?? []).map((d) => (d as { id: string }).id)
  const mortgageById = new Map<string, DiscoveryRow['mortgage']>()
  const childrenById = new Map<string, DiscoveryRow['children']>()
  if (discoveryIds.length > 0) {
    const { data: kids, error: kErr } = await db
      .from('case_discovery_children')
      .select('discovery_id, youngest_child_age')
      .in('discovery_id', discoveryIds)
    if (kErr) fail('read children details', kErr)
    for (const k of kids ?? []) {
      childrenById.set((k as { discovery_id: string }).discovery_id, {
        youngest_child_age: (k as { youngest_child_age: number | null }).youngest_child_age,
      })
    }
    const { data: mortgages, error: mErr } = await db
      .from('case_discovery_mortgage')
      .select('discovery_id, mortgage_balance, years_remaining, closing_date, lender_required')
      .in('discovery_id', discoveryIds)
    if (mErr) fail('read mortgage details', mErr)
    for (const m of mortgages ?? []) {
      const { discovery_id, ...facts } = m as { discovery_id: string } & NonNullable<DiscoveryRow['mortgage']>
      mortgageById.set(discovery_id, facts)
    }
  }

  const discoveries: DiscoveryRow[] = (discRes.data ?? []).map((d) => {
    const row = d as unknown as Record<string, unknown> & {
      id: string
      case_discovery_reasons: { reason_code: string }[]
      case_discovery_1035: unknown
    }
    // A one-to-one child embeds as an object (or null); tolerate an array too.
    const one = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null))
    const { case_discovery_reasons, case_discovery_1035, ...rest } = row
    return {
      ...(rest as unknown as Omit<DiscoveryRow, 'reasons' | 'mortgage' | 'review_1035'>),
      reasons: (case_discovery_reasons ?? []).map((r) => r.reason_code),
      mortgage: mortgageById.get(row.id) ?? null,
      children: childrenById.get(row.id) ?? null,
      review_1035: one<DiscoveryRow['review_1035']>(case_discovery_1035),
    }
  })

  const observations = (obsRes.data ?? []) as ObservationRow[]
  const hasObservation = observations.length > 0

  const policies: PolicyChoice[] = (polRes.data ?? []).map((p) => {
    const pol = p as Record<string, unknown>
    const insured = (pol.insured_customer_id as string | null) ?? (pol.owner_is_insured === false ? null : (pol.customer_id as string))
    const label = [pol.carrier, pol.product_type, pol.policy_number ? `#${pol.policy_number}` : null]
      .filter(Boolean)
      .join(' · ')
    return {
      id: pol.id as string,
      label: label || 'Policy',
      carrier: (pol.carrier as string | null) ?? null,
      product_type: (pol.product_type as string | null) ?? null,
      issue_date: (pol.issue_date as string | null) ?? null,
      cash_value_amount: pol.cash_value_amount == null ? null : Number(pol.cash_value_amount),
      cash_value_as_of: (pol.cash_value_as_of_date as string | null) ?? null,
      insured_matches: insured === customerId,
    }
  })

  // How each household member relates to the referred person, from the discoveries taken on this case.
  const { data: relRows, error: relErr } = await db
    .from('case_discovery')
    .select('covered_customer_id, relationship_to_referred')
    .eq('case_id', caseId)
  if (relErr) fail('read household', relErr)
  const relationshipOf = new Map<string, string>()
  for (const r of relRows ?? []) {
    const row = r as { covered_customer_id: string; relationship_to_referred: string }
    relationshipOf.set(row.covered_customer_id, row.relationship_to_referred)
  }
  const people: PersonChoice[] = household.members.map((m) => ({
    id: m.id,
    first_name: m.first_name,
    last_name: m.last_name,
    relationship: m.id === referredId ? null : (relationshipOf.get(m.id) ?? null),
    is_referred: m.id === referredId,
  }))

  const heightIn =
    cust.height_ft == null && cust.height_in == null
      ? null
      : (Number(cust.height_ft ?? 0) * 12) + Number(cust.height_in ?? 0)

  return {
    case: {
      id: c.id as string,
      internal_status: c.internal_status as string,
      lead_source: (c.lead_source as string | null) ?? null,
      referral_notes: (c.notes as string | null) ?? null,
      customer_id: customerId,
    },
    customer: {
      id: cust.id as string,
      first_name: cust.first_name as string,
      last_name: cust.last_name as string,
      age: cust.date_of_birth ? ageOn(cust.date_of_birth as string, today) : null,
    },
    people,
    reasons: (reasonsRes.data ?? []) as ReasonType[],
    suggested_kind: suggestKind((c.lead_source as string | null) ?? null),
    suggested_reasons: suggestReasons((c.lead_source as string | null) ?? null),
    discoveries,
    observations,
    current: (curRes.data as CurrentHealth | null) ?? null,
    legacy: hasObservation
      ? null
      : {
          tobacco_status: legacyTobacco((cust.tobacco_use as string | null) ?? null),
          height_in: heightIn,
          weight_lb: cust.weight_lbs == null ? null : Number(cust.weight_lbs),
        },
    policies,
  }
}

// ─── Writing ─────────────────────────────────────────────────────────────────

export interface Author {
  id: string
  name: string
}

async function assertReasonsAreActive(db: Db, reasons: string[]): Promise<void> {
  if (reasons.length === 0) return
  const { data, error } = await db
    .from('discovery_reason_types')
    .select('code')
    .in('code', reasons)
    .eq('is_active', true)
  if (error) fail('check reasons', error)
  if ((data ?? []).length !== new Set(reasons).size) {
    throw new DiscoveryError('One of the reasons is not on the list. Refresh and try again.', 400)
  }
}

/** The policy must belong to this person as the insured, and we copy the cash
 * value we relied on, because the policy's own value is overwritten over time. */
async function snapshotPolicy(
  db: Db,
  policyId: string,
  coveredCustomerId: string,
): Promise<{ cash_value_seen: number | null; cash_value_as_of: string | null }> {
  const { data, error } = await db
    .from('service_policies')
    .select('id, customer_id, insured_customer_id, owner_is_insured, cash_value_amount, cash_value_as_of_date')
    .eq('id', policyId)
    .maybeSingle()
  if (error) fail('read policy', error)
  if (!data) throw new DiscoveryError('That policy was not found.', 400)
  const insured = data.insured_customer_id ?? (data.owner_is_insured === false ? null : data.customer_id)
  if (insured !== coveredCustomerId) {
    throw new DiscoveryError('That policy is not insured by this person.', 400)
  }
  const cash = data.cash_value_amount == null ? null : Number(data.cash_value_amount)
  // The copied value needs its date (database rule); fall back to the day we looked.
  return {
    cash_value_seen: cash,
    cash_value_as_of: cash == null ? null : ((data.cash_value_as_of_date as string | null) ?? new Date().toISOString().slice(0, 10)),
  }
}

async function insertObservation(
  db: Db,
  args: {
    clientRequestId: string
    customerId: string
    discoveryId: string | null
    source: string
    health: HealthFacts
    author: Author
  },
): Promise<string> {
  const { data, error } = await db
    .from('person_health_observations')
    .insert({
      client_request_id: args.clientRequestId,
      customer_id: args.customerId,
      discovery_id: args.discoveryId,
      observed_on: args.health.observed_on,
      source: args.source,
      author_id: args.author.id,
      author_name: args.author.name,
      tobacco_status: args.health.tobacco_status,
      tobacco_last_used: args.health.tobacco_last_used,
      health_rating: args.health.health_rating,
      height_in: args.health.height_in,
      weight_lb: args.health.weight_lb,
      notes: args.health.notes,
    })
    .select('id')
    .single()
  if (isUniqueViolation(error)) {
    // The same request was already saved: that is success, not a duplicate.
    const { data: existing, error: e2 } = await db
      .from('person_health_observations')
      .select('id')
      .eq('client_request_id', args.clientRequestId)
      .single()
    if (e2 || !existing) fail('find saved observation', e2)
    return existing.id as string
  }
  if (error || !data) fail('save health answers', error)
  return data.id as string
}

async function writeReasons(db: Db, discoveryId: string, reasons: string[]): Promise<void> {
  if (reasons.length === 0) return
  const { error } = await db
    .from('case_discovery_reasons')
    .upsert(
      reasons.map((reason_code) => ({ discovery_id: discoveryId, reason_code })),
      { onConflict: 'discovery_id,reason_code', ignoreDuplicates: true },
    )
  if (error) fail('save reasons', error)
}

export async function createDiscovery(db: Db, input: DiscoveryCreate, author: Author): Promise<string> {
  const { data: c, error: cErr } = await db
    .from('cases')
    .select('id, customer_id')
    .eq('id', input.case_id)
    .eq('is_test', false)
    .maybeSingle()
  if (cErr) fail('read case', cErr)
  if (!c || !c.customer_id) throw new DiscoveryError('That referral was not found.', 404)
  const referredId = c.customer_id as string

  // About the referred person, or about someone in the same household.
  let customerId = referredId
  let relationship = 'self'
  if (input.covered_customer_id && input.covered_customer_id !== referredId) {
    if (!(OTHER_PERSON_RELATIONSHIPS as readonly string[]).includes(input.relationship_to_referred ?? '')) {
      throw new DiscoveryError('Say how this person relates to the referred person.', 400)
    }
    const { members } = await householdOf(db, referredId)
    if (!members.some((m) => m.id === input.covered_customer_id)) {
      throw new DiscoveryError('That person is not in this household.', 400)
    }
    customerId = input.covered_customer_id
    relationship = input.relationship_to_referred as string
  }

  await assertReasonsAreActive(db, input.reasons)
  const snapshot = input.review_1035?.policy_id
    ? await snapshotPolicy(db, input.review_1035.policy_id, customerId)
    : null

  // The discovery row. A retry of the same request finds the row it already made.
  let discoveryId: string
  const { data: made, error: insErr } = await db
    .from('case_discovery')
    .insert({
      client_request_id: input.client_request_id,
      case_id: input.case_id,
      covered_customer_id: customerId,
      relationship_to_referred: relationship,
      kind: input.kind,
      product_interest: input.product_interest,
      author_id: author.id,
      author_name: author.name,
      source: input.source,
      has_employer_coverage: input.has_employer_coverage,
      has_individual_coverage: input.has_individual_coverage,
      working_with_other_advisor: input.working_with_other_advisor,
      deadline_date: input.deadline_date,
      deadline_note: input.deadline_note,
      in_own_words: input.in_own_words,
      notes: input.notes,
      coverage_amount_requested: input.coverage_amount_requested,
      monthly_budget: input.monthly_budget,
      term_years_requested: input.term_years_requested,
    })
    .select('id')
    .single()
  if (isUniqueViolation(insErr)) {
    const { data: existing, error: e2 } = await db
      .from('case_discovery')
      .select('id')
      .eq('client_request_id', input.client_request_id)
      .single()
    if (e2 || !existing) fail('find saved discovery', e2)
    discoveryId = existing.id as string
  } else {
    if (insErr || !made) fail('save discovery', insErr)
    discoveryId = made.id as string
  }

  // The rest are safe to repeat: each ignores what already exists.
  await writeReasons(db, discoveryId, input.reasons)

  if (input.mortgage) {
    const { error } = await db.from('case_discovery_mortgage').upsert(
      { discovery_id: discoveryId, ...input.mortgage },
      { onConflict: 'discovery_id', ignoreDuplicates: true },
    )
    if (error) fail('save mortgage details', error)
  }
  if (input.children) {
    const { error } = await db.from('case_discovery_children').upsert(
      { discovery_id: discoveryId, ...input.children },
      { onConflict: 'discovery_id', ignoreDuplicates: true },
    )
    if (error) fail('save children details', error)
  }
  if (input.review_1035) {
    const { error } = await db.from('case_discovery_1035').upsert(
      { discovery_id: discoveryId, ...input.review_1035, ...(snapshot ?? { cash_value_seen: null, cash_value_as_of: null }) },
      { onConflict: 'discovery_id', ignoreDuplicates: true },
    )
    if (error) fail('save policy review details', error)
  }
  if (input.health) {
    await insertObservation(db, {
      clientRequestId: input.health_request_id,
      customerId,
      discoveryId,
      source: input.source,
      health: input.health,
      author,
    })
  }
  return discoveryId
}

/** Reopening a saved discovery: edits THIS discovery in place and stamps who and
 * when. The health entry saved WITH it is edited in place too (an unchanged one
 * is left alone); later changes in fact are new information, recorded as new
 * health entries. The kind cannot change. */
export async function correctDiscovery(
  db: Db,
  discoveryId: string,
  payload: DiscoveryPayload,
  author: Author,
): Promise<void> {
  const { data: existing, error } = await db
    .from('case_discovery')
    .select('id, kind, covered_customer_id, source')
    .eq('id', discoveryId)
    .maybeSingle()
  if (error) fail('read discovery', error)
  if (!existing) throw new DiscoveryError('That discovery was not found.', 404)
  if (existing.kind !== payload.kind) {
    throw new DiscoveryError('The kind of discovery cannot be changed once it is saved.', 400)
  }

  await assertReasonsAreActive(db, payload.reasons)
  const snapshot = payload.review_1035?.policy_id
    ? await snapshotPolicy(db, payload.review_1035.policy_id, existing.covered_customer_id as string)
    : null

  // Details must go before their reason can be removed.
  if (!payload.mortgage) {
    const { error: e } = await db.from('case_discovery_mortgage').delete().eq('discovery_id', discoveryId)
    if (e) fail('clear mortgage details', e)
  }
  if (!payload.children) {
    const { error: e } = await db.from('case_discovery_children').delete().eq('discovery_id', discoveryId)
    if (e) fail('clear children details', e)
  }

  const { data: have, error: hErr } = await db
    .from('case_discovery_reasons')
    .select('reason_code')
    .eq('discovery_id', discoveryId)
  if (hErr) fail('read reasons', hErr)
  const current = new Set((have ?? []).map((r) => r.reason_code as string))
  const wanted = new Set(payload.reasons)
  const toRemove = [...current].filter((r) => !wanted.has(r))
  const toAdd = [...wanted].filter((r) => !current.has(r))
  if (toRemove.length > 0) {
    const { error: e } = await db
      .from('case_discovery_reasons')
      .delete()
      .eq('discovery_id', discoveryId)
      .in('reason_code', toRemove)
    if (e) fail('remove reasons', e)
  }
  await writeReasons(db, discoveryId, toAdd)

  if (payload.mortgage) {
    const { error: e } = await db
      .from('case_discovery_mortgage')
      .upsert({ discovery_id: discoveryId, ...payload.mortgage }, { onConflict: 'discovery_id' })
    if (e) fail('save mortgage details', e)
  }
  if (payload.children) {
    const { error: e } = await db
      .from('case_discovery_children')
      .upsert({ discovery_id: discoveryId, ...payload.children }, { onConflict: 'discovery_id' })
    if (e) fail('save children details', e)
  }
  if (payload.review_1035) {
    const { error: e } = await db.from('case_discovery_1035').upsert(
      { discovery_id: discoveryId, ...payload.review_1035, ...(snapshot ?? { cash_value_seen: null, cash_value_as_of: null }) },
      { onConflict: 'discovery_id' },
    )
    if (e) fail('save policy review details', e)
  }

  const { error: uErr } = await db
    .from('case_discovery')
    .update({
      product_interest: payload.product_interest,
      has_employer_coverage: payload.has_employer_coverage,
      has_individual_coverage: payload.has_individual_coverage,
      working_with_other_advisor: payload.working_with_other_advisor,
      deadline_date: payload.deadline_date,
      deadline_note: payload.deadline_note,
      in_own_words: payload.in_own_words,
      notes: payload.notes,
      coverage_amount_requested: payload.coverage_amount_requested,
      monthly_budget: payload.monthly_budget,
      term_years_requested: payload.term_years_requested,
      edited_at: new Date().toISOString(),
      edited_by_id: author.id,
    })
    .eq('id', discoveryId)
  if (uErr) fail('save correction', uErr)

  if (payload.health) await saveLinkedHealth(db, discoveryId, existing.covered_customer_id as string, existing.source as string, payload.health, author)
}

const same = <T,>(a: T | null | undefined, b: T | null | undefined) => (a ?? null) === (b ?? null)

/** The health entry that was saved with a discovery: edit it in place if it
 * changed, or create it if the discovery was saved without one. */
async function saveLinkedHealth(
  db: Db,
  discoveryId: string,
  customerId: string,
  source: string,
  h: HealthFacts,
  author: Author,
): Promise<void> {
  const { data: linked, error } = await db
    .from('person_health_observations')
    .select('id, observed_on, tobacco_status, tobacco_last_used, health_rating, height_in, weight_lb, notes')
    .eq('discovery_id', discoveryId)
    .order('recorded_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) fail('read health entry', error)
  if (!linked) {
    await insertObservation(db, {
      clientRequestId: crypto.randomUUID(),
      customerId,
      discoveryId,
      source,
      health: h,
      author,
    })
    return
  }
  const unchanged =
    same(linked.observed_on, h.observed_on) &&
    same(linked.tobacco_status, h.tobacco_status) &&
    same(linked.tobacco_last_used, h.tobacco_last_used) &&
    same(linked.health_rating, h.health_rating) &&
    same(linked.height_in, h.height_in) &&
    same(linked.weight_lb, h.weight_lb) &&
    same(linked.notes, h.notes)
  if (unchanged) return
  await correctObservation(db, linked.id as string, h, author)
}

/** New information: a new dated row. The earlier answers stay as they were. */
export async function createObservation(db: Db, input: ObservationCreate, author: Author): Promise<string> {
  const { data: cust, error } = await db
    .from('customers')
    .select('id')
    .eq('id', input.customer_id)
    .maybeSingle()
  if (error) fail('read customer', error)
  if (!cust) throw new DiscoveryError('That customer was not found.', 404)
  return insertObservation(db, {
    clientRequestId: input.client_request_id,
    customerId: input.customer_id,
    discoveryId: input.discovery_id,
    source: input.source,
    health: input.health,
    author,
  })
}

/** A correction: edits THAT observation in place. No new history is made. */
export async function correctObservation(
  db: Db,
  observationId: string,
  health: HealthFacts,
  author: Author,
): Promise<void> {
  const { data: existing, error } = await db
    .from('person_health_observations')
    .select('id')
    .eq('id', observationId)
    .maybeSingle()
  if (error) fail('read observation', error)
  if (!existing) throw new DiscoveryError('That entry was not found.', 404)
  const { error: uErr } = await db
    .from('person_health_observations')
    .update({
      observed_on: health.observed_on,
      tobacco_status: health.tobacco_status,
      tobacco_last_used: health.tobacco_last_used,
      health_rating: health.health_rating,
      height_in: health.height_in,
      weight_lb: health.weight_lb,
      notes: health.notes,
      edited_at: new Date().toISOString(),
      edited_by_id: author.id,
    })
    .eq('id', observationId)
  if (uErr) fail('save correction', uErr)
}

// ─── Other people on the referral ────────────────────────────────────────────

/** Adds someone to the referred person's household so a discovery can be taken
 * for them (a spouse, a child). They become a light customer record: name and
 * the household's address, no phone (it is usually the referred person's, and
 * would be flagged as a duplicate). Safe to repeat: the same name in the same
 * household returns the person who is already there. No case is opened. */
export async function addHouseholdPerson(
  db: Db,
  input: { case_id: string; first_name: string; last_name: string; relationship: string },
): Promise<PersonChoice> {
  const first = normalizeNameInput(input.first_name)
  const last = normalizeNameInput(input.last_name)
  if (first.status !== 'valid' || last.status !== 'valid' || !first.value || !last.value) {
    throw new DiscoveryError('Enter a first and last name.', 400)
  }
  const firstName: string = first.value
  const lastName: string = last.value
  if (!(OTHER_PERSON_RELATIONSHIPS as readonly string[]).includes(input.relationship)) {
    throw new DiscoveryError('Say how this person relates to the referred person.', 400)
  }
  const { data: c, error: cErr } = await db
    .from('cases')
    .select('id, customer_id')
    .eq('id', input.case_id)
    .eq('is_test', false)
    .maybeSingle()
  if (cErr) fail('read case', cErr)
  if (!c || !c.customer_id) throw new DiscoveryError('That referral was not found.', 404)
  const referredId = c.customer_id as string

  const household = await householdOf(db, referredId)
  const same = household.members.find(
    (m) => m.first_name.trim().toLowerCase() === firstName.toLowerCase() && (m.last_name ?? '').trim().toLowerCase() === lastName.toLowerCase(),
  )
  if (same) {
    return { id: same.id, first_name: same.first_name, last_name: same.last_name, relationship: input.relationship, is_referred: same.id === referredId }
  }

  const { data: ref, error: rErr } = await db
    .from('customers')
    .select('agency_id, street, city, state, zip')
    .eq('id', referredId)
    .single()
  if (rErr || !ref) fail('read referred person', rErr)

  const now = new Date().toISOString()
  let groupId = household.groupId
  if (!groupId) {
    const { data: grp, error: gErr } = await db
      .from('customer_groups')
      .insert({ agency_id: ref.agency_id ?? null, updated_at: now })
      .select('id')
      .single()
    if (gErr || !grp) fail('create household', gErr)
    groupId = grp.id as string
    const { error: lErr } = await db.from('customers').update({ customer_group_id: groupId, updated_at: now }).eq('id', referredId)
    if (lErr) fail('link household', lErr)
  }

  const { data: made, error: mErr } = await db
    .from('customers')
    .insert({
      first_name: firstName,
      last_name: lastName,
      agency_id: ref.agency_id ?? null,
      street: ref.street ?? null,
      city: ref.city ?? null,
      state: ref.state ?? null,
      zip: ref.zip ?? null,
      customer_group_id: groupId,
      is_test: false,
    })
    .select('id')
    .single()
  if (mErr || !made) fail('add person', mErr)
  return { id: made.id as string, first_name: firstName, last_name: lastName, relationship: input.relationship, is_referred: false }
}