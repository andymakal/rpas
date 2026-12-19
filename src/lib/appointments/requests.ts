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
import { loadEligiblePeople } from './eligibility'
import { resolveContactOptions } from '@/lib/stewardship/contact-options'
import { readUnusableChannelsByCustomer } from '@/lib/stewardship/attempt-history'
import { loadEmailCopies } from '@/lib/email/email-copies'

export const PROJECT_REVIEW_SOURCE = 'project_customer_review'

/** A calendar block in one of these states means the appointment is real. */
export const LIVE_BLOCK_STATUSES = ['proposed', 'confirmed', 'kept'] as const

/** A 1035 review needs time; schedule an hour unless the scheduler shortens it. */
export const REVIEW_MINUTES = 60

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
  first_name: string | null
  phone: string | null
  email: string | null
  /** Which follow-up touches can be used when the call does not connect,
   * decided by the shared contact-options rule (with any recorded bad number or
   * bounced email subtracted, and a texting opt-out honored). */
  can_text: boolean
  can_email: boolean
  sms_opt_out: boolean
  /** Who is copied on an email to this customer (their LSP and agency). */
  email_copies: string[]
  /** The customer's zone abbreviation for the time picker, e.g. "ET". */
  customer_zone_label: string | null
  /** What the appointment is for, plain: "1035 review". */
  purpose_label: string
  /** Why this customer is on the list, in one plain line. */
  reason: string
  /** When the producer's decision made this a request (for ordering). */
  requested_at: string | null
  /** True when it is time to call (no retry date, or the date has arrived).
   * False while waiting for a retry date; still listed so anyone can call again
   * early ("Trying again later"). */
  due: boolean
  /** The retry date, when waiting for one. */
  next_attempt_on: string | null
  /** Who the appointment defaults to being with (null = the scheduler picks). */
  default_with_id: string | null
  /** The appointment length to start from, in minutes. */
  default_duration_minutes: number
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
}

export interface AppointmentRequestList {
  items: AppointmentRequest[]
  /** How many items are waiting for a retry date (the not-due items in items). */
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
  street: string | null
  address_line1: string | null
  city: string | null
  state: string | null
  zip: string | null
  sms_opt_out: boolean | null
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
      .select('id, first_name, last_name, phone, email, street, address_line1, city, state, zip, sms_opt_out, is_test')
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

/** How many requests are due to work right now. */
export async function countDueAppointmentRequests(supabase: SupabaseClient): Promise<number> {
  const { due } = await loadOpenReviewRows(supabase)
  return due.length
}

/** Due now, and waiting for a call-back date. Used by My Work, so the card is
 * there whenever anyone is on the list, not only when someone is due. */
export async function countAppointmentRequests(
  supabase: SupabaseClient,
): Promise<{ due: number; waiting: number }> {
  const { due, held } = await loadOpenReviewRows(supabase)
  return { due: due.length, waiting: held.length }
}

/** Read the live list of customers who need an appointment set. */
export async function loadAppointmentRequests(supabase: SupabaseClient): Promise<AppointmentRequestList> {
  // Who a 1035 review can be with is decided by the appointment-eligibility rule
  // (an active, life-licensed producer today), not by a list in the code.
  const [{ due, held, customers }, team] = await Promise.all([
    loadOpenReviewRows(supabase),
    loadEligiblePeople(supabase, 'life_review'),
  ])

  // Permanent policies, the ones the review is about.
  const policiesByCustomer = new Map<string, RequestPolicy[]>()
  // Every open request is listed: due ones to work now, and the ones waiting for
  // a retry date, so a caller can still open one and try again early.
  const open = [...due, ...held]
  await chunked(Array.from(new Set(open.map((r) => r.customer_id))), async (chunk) => {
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

  // Follow-up touches each customer can take (voicemail is always possible on a
  // working number; text and email depend on the contact facts). Value-scoped
  // unusable channels mean a replaced bad number or bounced email counts again.
  const dueCustomerIds = Array.from(new Set(open.map((r) => r.customer_id)))
  const current = new Map(
    dueCustomerIds.map((id) => {
      const c = customers.get(id) as CustomerRow
      return [id, { email: c.email, phone: c.phone }] as const
    }),
  )
  const [unusableByCustomer, copiesByCustomer] = await Promise.all([
    readUnusableChannelsByCustomer(supabase, dueCustomerIds, current),
    loadEmailCopies(supabase, dueCustomerIds),
  ])
  const optionsByCustomer = new Map<string, { canText: boolean; canEmail: boolean }>()
  for (const id of dueCustomerIds) {
    const c = customers.get(id) as CustomerRow
    const o = await resolveContactOptions(
      { phone: c.phone, email: c.email, street: c.street, address_line1: c.address_line1, city: c.city, state: c.state, zip: c.zip },
      Array.from(unusableByCustomer.get(id) ?? []),
      c.sms_opt_out === true,
    )
    optionsByCustomer.set(id, { canText: o.canText, canEmail: o.canEmail })
  }

  const now = new Date()
  const today = agencyToday()
  const items: AppointmentRequest[] = open.map((r) => {
    const c = customers.get(r.customer_id) as CustomerRow
    const zone = deriveCustomerZone(c.state)?.timeZone ?? null
    const tried = r.schedule_attempts ?? 0
    return {
      key: `${PROJECT_REVIEW_SOURCE}:${r.id}`,
      source_type: PROJECT_REVIEW_SOURCE,
      source_id: r.id,
      customer_id: r.customer_id,
      customer_name: fullName(c) || 'Unnamed customer',
      first_name: c.first_name,
      phone: c.phone,
      email: c.email,
      can_text: optionsByCustomer.get(r.customer_id)?.canText ?? false,
      can_email: optionsByCustomer.get(r.customer_id)?.canEmail ?? false,
      sms_opt_out: c.sms_opt_out === true,
      email_copies: copiesByCustomer.get(r.customer_id) ?? [],
      customer_zone_label: zone ? zoneAbbreviation(zone, now) : null,
      purpose_label: '1035 review',
      reason:
        tried === 0
          ? 'Determined a 1035 candidate. No appointment is set yet.'
          : `Determined a 1035 candidate. ${tried} ${tried === 1 ? 'attempt' : 'attempts'} to schedule so far.`,
      requested_at: r.determined_at,
      due: !r.schedule_next_attempt_on || r.schedule_next_attempt_on <= today,
      next_attempt_on: r.schedule_next_attempt_on,
      // Nobody is preselected: the scheduler picks who, by who is available.
      default_with_id: null,
      default_duration_minutes: REVIEW_MINUTES,
      attempts: tried,
      last_attempt_at: r.schedule_last_attempt_at,
      producer_note: r.notes?.trim() || null,
      project_name: r.projects?.name ?? '1035 review',
      policies: policiesByCustomer.get(r.customer_id) ?? [],
    }
  })

  // Due first, longest-waiting first (the oldest decision is the most overdue);
  // then the ones waiting for a retry date, soonest retry first.
  items.sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1
    if (!a.due) return (a.next_attempt_on ?? '').localeCompare(b.next_attempt_on ?? '')
    return (a.requested_at ?? '').localeCompare(b.requested_at ?? '')
  })
  return { items, heldCount: held.length, team }
}
