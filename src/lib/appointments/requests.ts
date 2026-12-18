/**
 * Appointment requests (server-only): the customers someone needs to call to put
 * an appointment on a producer's calendar.
 *
 * "Schedule appointments" is one activity with one workbench. WHAT needs an
 * appointment comes from a source; each source turns its own records into the
 * same shape, `AppointmentRequest`, and the screen works them all the same way.
 * Today there is one source:
 *
 *   project_customer_review  A 1035 review candidate. The producer marked the
 *                            customer a candidate and nobody has set the
 *                            appointment yet.
 *
 * A new source (a referral the agency called, a follow-up after an appointment)
 * adds one loader here and one outcome handler in the action route. The screen,
 * the panel and the booking do not change.
 *
 * "Scheduled" is never stored as a flag. A request is satisfied when a live
 * calendar_blocks appointment references it (source_type + source_id), so a
 * cancelled or missed appointment puts the customer straight back in the queue.
 *
 * Customers marked hands-off (already working with another active specialist)
 * are left out, the same way the other workflows leave them out.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { DateTime } from 'luxon'
import { loadHandsOffCustomerIds } from '@/lib/customers/other-specialist'
import { deriveCustomerZone } from '@/lib/calendar/customer-zone'
import { FALLBACK_ACTOR_TIME_ZONE, zoneAbbreviation } from '@/lib/time'
import { isPermanent } from '@/lib/policies/product-type'

export const PROJECT_REVIEW_SOURCE = 'project_customer_review'

/** A calendar block in one of these states means the appointment is real. */
export const LIVE_BLOCK_STATUSES = ['proposed', 'confirmed', 'kept'] as const

/** Days until we try again after a call that did not connect. */
export const RETRY_DAYS = 3

export interface RequestPolicy {
  id: string
  policy_number: string
  carrier: string | null
  product_type: string | null
  face_amount: number | null
  cash_value_amount: number | null
  issue_date: string | null
  coverage_status: string | null
  annual_premium: number | null
  rate_class: string | null
  insured_name: string | null
  sa_status: string | null
}

export interface AppointmentRequest {
  /** `${source_type}:${source_id}`, unique across sources. */
  key: string
  source_type: typeof PROJECT_REVIEW_SOURCE
  source_id: string
  customer_id: string
  customer_name: string
  phone: string | null
  email: string | null
  /** The customer's zone abbreviation for the time picker, e.g. "ET". */
  customer_zone_label: string | null
  /** What the appointment is for, plain: "1035 review". */
  purpose_label: string
  /** Why this customer is on the list, in one plain line. */
  reason: string
  /** When the producer's decision made this a request (for ordering). */
  requested_at: string | null
  /** Who the appointment defaults to being with. */
  default_with_id: string | null
  attempts: number
  last_attempt_at: string | null
  /** The producer's own note on the determination, if any. */
  producer_note: string | null
  /** Source-specific context for the information column. */
  project_name: string
  policies: RequestPolicy[]
}

export interface RequestTeamMember {
  id: string
  name: string
  primary: boolean
}

export interface AppointmentRequestList {
  items: AppointmentRequest[]
  /** Requests waiting for their retry date (not shown until due). */
  heldCount: number
  /** Who an appointment can be with. */
  team: RequestTeamMember[]
}

type ReviewRow = {
  id: string
  project_id: string
  customer_id: string
  determined_at: string | null
  notes: string | null
  schedule_attempts: number | null
  schedule_last_attempt_at: string | null
  schedule_next_attempt_on: string | null
  projects: { name: string | null; status: string | null } | null
}

type CustomerRow = {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  state: string | null
  is_test: boolean
}

type PolicyRow = {
  id: string
  customer_id: string | null
  policy_number: string
  carrier: string | null
  product_type: string | null
  face_amount: number | string | null
  cash_value_amount: number | string | null
  issue_date: string | null
  coverage_status: string | null
  annual_premium: number | string | null
  rate_class: string | null
  insured_first_name: string | null
  insured_last_name: string | null
  sa_status: string | null
}

const CHUNK = 100

/** Today's date as 'YYYY-MM-DD' on the agency's own calendar. */
export function agencyToday(offsetDays = 0): string {
  return DateTime.now().setZone(FALLBACK_ACTOR_TIME_ZONE).plus({ days: offsetDays }).toISODate() as string
}

function num(v: number | string | null): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function fullName(p: { first_name: string | null; last_name: string | null } | null): string {
  if (!p) return ''
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim()
}

async function chunked<T>(items: T[], fn: (chunk: T[]) => Promise<void>) {
  for (let i = 0; i < items.length; i += CHUNK) await fn(items.slice(i, i + CHUNK))
}

/**
 * The review rows that still need an appointment: a candidate on an active
 * project, not declined, with no live appointment on the calendar, for a
 * customer who is not a test record or hands-off. Split into those due now and
 * those waiting for their retry date.
 */
async function loadOpenReviewRows(supabase: SupabaseClient): Promise<{
  due: ReviewRow[]
  held: ReviewRow[]
  customers: Map<string, CustomerRow>
}> {
  const { data, error } = await supabase
    .from('project_customer_reviews')
    .select(
      `id, project_id, customer_id, determined_at, notes,
       schedule_attempts, schedule_last_attempt_at, schedule_next_attempt_on,
       projects!inner ( name, status )`,
    )
    .eq('determination', 'candidate')
    .is('schedule_declined_at', null)
    .eq('projects.status', 'active')
  if (error) throw new Error(`Scheduling requests read failed: ${error.message}`)
  const all = (data ?? []) as unknown as ReviewRow[]
  if (all.length === 0) return { due: [], held: [], customers: new Map() }

  // Drop the ones that already have a live appointment.
  const scheduled = new Set<string>()
  await chunked(all.map((r) => r.id), async (chunk) => {
    const { data: blocks, error: bErr } = await supabase
      .from('calendar_blocks')
      .select('source_id')
      .eq('source_type', PROJECT_REVIEW_SOURCE)
      .eq('is_current', true)
      .in('status', [...LIVE_BLOCK_STATUSES])
      .in('source_id', chunk)
    if (bErr) throw new Error(`Scheduling appointments read failed: ${bErr.message}`)
    for (const b of (blocks ?? []) as { source_id: string }[]) scheduled.add(b.source_id)
  })
  const open = all.filter((r) => !scheduled.has(r.id))

  const customerIds = Array.from(new Set(open.map((r) => r.customer_id)))
  const handsOff = await loadHandsOffCustomerIds(supabase, customerIds)
  const customers = new Map<string, CustomerRow>()
  await chunked(customerIds.filter((id) => !handsOff.has(id)), async (chunk) => {
    const { data: rows, error: cErr } = await supabase
      .from('customers')
      .select('id, first_name, last_name, phone, email, state, is_test')
      .in('id', chunk)
    if (cErr) throw new Error(`Scheduling customers read failed: ${cErr.message}`)
    for (const c of (rows ?? []) as CustomerRow[]) if (!c.is_test) customers.set(c.id, c)
  })

  const today = agencyToday()
  const workable = open.filter((r) => customers.has(r.customer_id))
  return {
    due: workable.filter((r) => !r.schedule_next_attempt_on || r.schedule_next_attempt_on <= today),
    held: workable.filter((r) => r.schedule_next_attempt_on && r.schedule_next_attempt_on > today),
    customers,
  }
}

/** How many requests are due to work right now. Used by My Work. */
export async function countDueAppointmentRequests(supabase: SupabaseClient): Promise<number> {
  const { due } = await loadOpenReviewRows(supabase)
  return due.length
}

/**
 * Who a review appointment can be with: every active producer routed to the
 * determination work (the senior producers who run the review), primary first.
 */
async function loadReviewTeam(supabase: SupabaseClient): Promise<RequestTeamMember[]> {
  const { data: wf, error: wfErr } = await supabase
    .from('work_functions')
    .select('id')
    .eq('canonical_key', 'determination')
    .maybeSingle()
  if (wfErr) throw new Error(`Scheduling team read failed: ${wfErr.message}`)
  if (!wf) return []
  const { data, error } = await supabase
    .from('producer_work_functions')
    .select('assignment_type, producers!inner ( id, first_name, last_name, is_active )')
    .eq('work_function_id', wf.id)
    .in('assignment_type', ['primary', 'support'])
  if (error) throw new Error(`Scheduling team read failed: ${error.message}`)
  const out = new Map<string, RequestTeamMember>()
  for (const r of (data ?? []) as unknown as {
    assignment_type: string
    producers: { id: string; first_name: string | null; last_name: string | null; is_active: boolean | null }
  }[]) {
    const p = r.producers
    if (!p || p.is_active === false) continue
    const prev = out.get(p.id)
    out.set(p.id, {
      id: p.id,
      name: fullName(p) || 'Unnamed',
      primary: (prev?.primary ?? false) || r.assignment_type === 'primary',
    })
  }
  return Array.from(out.values()).sort(
    (a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name),
  )
}

/** Read the live list of customers who need an appointment set. */
export async function loadAppointmentRequests(supabase: SupabaseClient): Promise<AppointmentRequestList> {
  const [{ due, held, customers }, team] = await Promise.all([loadOpenReviewRows(supabase), loadReviewTeam(supabase)])

  // Permanent policies, the ones the review is about.
  const policiesByCustomer = new Map<string, RequestPolicy[]>()
  await chunked(Array.from(new Set(due.map((r) => r.customer_id))), async (chunk) => {
    const { data, error } = await supabase
      .from('service_policies')
      .select(
        'id, customer_id, policy_number, carrier, product_type, face_amount, cash_value_amount, issue_date, coverage_status, annual_premium, rate_class, insured_first_name, insured_last_name, sa_status',
      )
      .in('customer_id', chunk)
      .eq('is_test', false)
      .order('issue_date', { ascending: false })
    if (error) throw new Error(`Scheduling policies read failed: ${error.message}`)
    for (const p of (data ?? []) as PolicyRow[]) {
      if (!p.customer_id || !isPermanent(p.product_type)) continue
      const list = policiesByCustomer.get(p.customer_id) ?? []
      list.push({
        id: p.id,
        policy_number: p.policy_number,
        carrier: p.carrier,
        product_type: p.product_type,
        face_amount: num(p.face_amount),
        cash_value_amount: num(p.cash_value_amount),
        issue_date: p.issue_date,
        coverage_status: p.coverage_status,
        annual_premium: num(p.annual_premium),
        rate_class: p.rate_class,
        insured_name: [p.insured_first_name, p.insured_last_name].filter(Boolean).join(' ') || null,
        sa_status: p.sa_status,
      })
      policiesByCustomer.set(p.customer_id, list)
    }
  })

  const defaultWith = team[0]?.id ?? null
  const now = new Date()
  const items: AppointmentRequest[] = due.map((r) => {
    const c = customers.get(r.customer_id) as CustomerRow
    const zone = deriveCustomerZone(c.state)?.timeZone ?? null
    const tried = r.schedule_attempts ?? 0
    return {
      key: `${PROJECT_REVIEW_SOURCE}:${r.id}`,
      source_type: PROJECT_REVIEW_SOURCE,
      source_id: r.id,
      customer_id: r.customer_id,
      customer_name: fullName(c) || 'Unnamed customer',
      phone: c.phone,
      email: c.email,
      customer_zone_label: zone ? zoneAbbreviation(zone, now) : null,
      purpose_label: '1035 review',
      reason:
        tried === 0
          ? 'Determined a 1035 candidate. No appointment is set yet.'
          : `Determined a 1035 candidate. ${tried} ${tried === 1 ? 'attempt' : 'attempts'} to schedule so far.`,
      requested_at: r.determined_at,
      default_with_id: defaultWith,
      attempts: tried,
      last_attempt_at: r.schedule_last_attempt_at,
      producer_note: r.notes?.trim() || null,
      project_name: r.projects?.name ?? '1035 review',
      policies: policiesByCustomer.get(r.customer_id) ?? [],
    }
  })

  // Longest-waiting first: the oldest decision is the one most overdue.
  items.sort((a, b) => (a.requested_at ?? '').localeCompare(b.requested_at ?? ''))
  return { items, heldCount: held.length, team }
}
