/**
 * Triage worklist (server-only): the referrals that arrived and have not yet been
 * routed to a producer. A triage item is a case at the `triage` stage.
 *
 * It is a shared queue. Nobody owns an item; the work reservation keeps two
 * people off the same customer. An item is DUE when it has no follow-up date or
 * the date has arrived. After a call that did not connect (or a "call me later"),
 * the follow-up date moves forward and the item waits under "Trying again later",
 * still listed so anyone can call early.
 *
 * Order for the due items: hot leads first, then the one that has waited longest.
 *
 * Customers marked hands-off (already working with another active specialist) are
 * left out, the same way the other workflows leave them out.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadHandsOffCustomerIds } from '@/lib/customers/other-specialist'
import { deriveCustomerZone } from '@/lib/calendar/customer-zone'
import { zoneAbbreviation } from '@/lib/time'
import { resolveContactOptions } from '@/lib/stewardship/contact-options'
import { readUnusableChannelsByCustomer } from '@/lib/stewardship/attempt-history'
import { loadEmailCopies } from '@/lib/email/email-copies'
import { agencyToday } from '@/lib/appointments/requests'

export const TRIAGE_STAGE = 'triage'

/** Days until we try again after a call that did not connect. */
export const TRIAGE_RETRY_DAYS = 2

export interface TriageItem {
  case_id: string
  customer_id: string
  customer_name: string
  first_name: string | null
  phone: string | null
  email: string | null
  /** Which follow-up touches can be used when the call does not connect. */
  can_text: boolean
  can_email: boolean
  sms_opt_out: boolean
  email_copies: string[]
  customer_zone_label: string | null
  is_hot: boolean
  lead_source: string | null
  /** What the referral said (the LSP's own note), if anything. */
  referral_notes: string | null
  agency_name: string | null
  /** The referring LSP's full and first name, when the case has one. */
  lsp_name: string | null
  lsp_first_name: string | null
  has_lsp: boolean
  created_at: string
  /** Whole days since the referral arrived. */
  days_waiting: number
  attempts: number
  last_contact_at: string | null
  follow_up_date: string | null
  /** True when it is time to call. */
  due: boolean
}

export interface TriageTeamMember {
  id: string
  name: string
}

export interface TriageList {
  items: TriageItem[]
  due: number
  waiting: number
}

type CaseRow = {
  id: string
  customer_id: string | null
  created_at: string
  is_hot_lead: boolean | null
  follow_up_date: string | null
  touches: number | null
  last_contact_at: string | null
  lead_source: string | null
  notes: string | null
  agent_id: string | null
  lsp_name: string | null
  lsp_email: string | null
  customers: {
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
  } | null
  agents: { first_name: string | null; last_name: string | null; email: string | null } | null
  agencies: { name: string | null; display_name: string | null } | null
}

function fullName(p: { first_name: string | null; last_name: string | null } | null): string {
  if (!p) return ''
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim()
}

function daysBetween(fromIso: string, today: string): number {
  const a = new Date(fromIso.slice(0, 10) + 'T00:00:00Z').getTime()
  const b = new Date(today + 'T00:00:00Z').getTime()
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

async function loadRows(supabase: SupabaseClient): Promise<CaseRow[]> {
  // Multiple FK paths exist between cases and customers, so the customer join
  // must carry the FK hint.
  const { data, error } = await supabase
    .from('cases')
    .select(
      `id, customer_id, created_at, is_hot_lead, follow_up_date, touches, last_contact_at, lead_source, notes,
       agent_id, lsp_name, lsp_email,
       customers!customer_id ( first_name, last_name, phone, email, street, address_line1, city, state, zip, sms_opt_out ),
       agents!agent_id ( first_name, last_name, email ),
       agencies!agency_id ( name, display_name )`,
    )
    .eq('is_test', false)
    .eq('internal_status', TRIAGE_STAGE)
  if (error) throw new Error(`Triage read failed: ${error.message}`)
  const rows = ((data ?? []) as unknown as CaseRow[]).filter((r) => r.customer_id && r.customers)
  const handsOff = await loadHandsOffCustomerIds(
    supabase,
    Array.from(new Set(rows.map((r) => r.customer_id as string))),
  )
  return rows.filter((r) => !handsOff.has(r.customer_id as string))
}

/** Due now and waiting for a retry date. Used by My Work. */
export async function countTriage(supabase: SupabaseClient): Promise<{ due: number; waiting: number }> {
  const rows = await loadRows(supabase)
  const today = agencyToday()
  const due = rows.filter((r) => !r.follow_up_date || r.follow_up_date <= today).length
  return { due, waiting: rows.length - due }
}

/** The live triage list, due items first. */
export async function loadTriageWorklist(supabase: SupabaseClient): Promise<TriageList> {
  const rows = await loadRows(supabase)
  const today = agencyToday()
  const customerIds = Array.from(new Set(rows.map((r) => r.customer_id as string)))
  const current = new Map(
    rows.map((r) => [r.customer_id as string, { email: r.customers?.email ?? null, phone: r.customers?.phone ?? null }] as const),
  )
  const [unusableByCustomer, copiesByCustomer] = await Promise.all([
    readUnusableChannelsByCustomer(supabase, customerIds, current),
    loadEmailCopies(supabase, customerIds),
  ])
  const now = new Date()
  const items: TriageItem[] = []
  for (const r of rows) {
    const c = r.customers!
    const id = r.customer_id as string
    const o = await resolveContactOptions(
      { phone: c.phone, email: c.email, street: c.street, address_line1: c.address_line1, city: c.city, state: c.state, zip: c.zip },
      Array.from(unusableByCustomer.get(id) ?? []),
      c.sms_opt_out === true,
    )
    const zone = deriveCustomerZone(c.state)?.timeZone ?? null
    const lsp = fullName(r.agents) || (r.lsp_name ?? '').trim()
    items.push({
      case_id: r.id,
      customer_id: id,
      customer_name: fullName(c) || 'Unnamed customer',
      first_name: c.first_name,
      phone: c.phone,
      email: c.email,
      can_text: o.canText,
      can_email: o.canEmail,
      sms_opt_out: c.sms_opt_out === true,
      email_copies: copiesByCustomer.get(id) ?? [],
      customer_zone_label: zone ? zoneAbbreviation(zone, now) : null,
      is_hot: r.is_hot_lead === true,
      lead_source: r.lead_source,
      referral_notes: r.notes?.trim() || null,
      agency_name: r.agencies?.display_name || r.agencies?.name || null,
      lsp_name: lsp || null,
      lsp_first_name: (r.agents?.first_name ?? lsp.split(' ')[0] ?? '').trim() || null,
      has_lsp: !!r.agent_id || !!lsp || !!r.lsp_email,
      created_at: r.created_at,
      days_waiting: daysBetween(r.created_at, today),
      attempts: r.touches ?? 0,
      last_contact_at: r.last_contact_at,
      follow_up_date: r.follow_up_date,
      due: !r.follow_up_date || r.follow_up_date <= today,
    })
  }
  items.sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1
    if (!a.due) return (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? '')
    if (a.is_hot !== b.is_hot) return a.is_hot ? -1 : 1
    return a.created_at.localeCompare(b.created_at)
  })
  const due = items.filter((i) => i.due).length
  return { items, due, waiting: items.length - due }
}
