/**
 * Quote Follow-Up worklist (server-only).
 *
 * The live set of quotes to follow up on: every non-test case whose stage is
 * `quoted`. There is no new table. A quote is a case; its contact log is
 * `case_touches`; the stage it came from is `case_status_history`; the customer
 * is the contact. Everything is read here and shaped for the one workflow screen.
 *
 * Scope (the three views on the screen):
 *   - 'mine'       : quotes the signed-in producer owns.
 *   - 'unassigned' : quotes nobody owns (anyone can take them).
 *   - 'assigned'   : quotes a TEAMMATE owns, optionally narrowed to one teammate
 *                    (ownerId), e.g. Dulce helping Tyler.
 * Counts for every view, and per teammate, are always returned so the screen can
 * label its buttons without a second read.
 *
 * Customers marked hands-off (already working with another active specialist)
 * are left out, the same way the other workflows leave them out.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadHandsOffCustomerIds } from '@/lib/customers/other-specialist'
import {
  classifyQuoteContact,
  compareQuotesForWork,
  ownershipOf,
  type QuoteContactKind,
  type QuoteOwnership,
} from './classify'

export type QuoteScope = 'mine' | 'unassigned' | 'assigned'

export function isQuoteScope(v: unknown): v is QuoteScope {
  return v === 'mine' || v === 'unassigned' || v === 'assigned'
}

export interface QuoteTouchRow {
  touch_type: string
  notes: string | null
  touched_at: string
  touched_by: string | null
}

export interface QuoteItem {
  case_id: string
  customer_id: string
  customer_name: string
  phone: string | null
  email: string | null
  ownership: QuoteOwnership
  /** The owning producer's id, or null when nobody owns it. */
  owner_id: string | null
  /** Display name of the owning producer, when owned. */
  owner_name: string | null
  /** The referring LSP (agents row) when the case has one; null means the quote
   * was not referred, so there is nowhere to send it back to. */
  lsp_name: string | null
  has_lsp: boolean
  quoted_at: string | null
  follow_up_date: string | null
  quote: {
    carrier: string | null
    product_type: string | null
    face_amount: number | null
    annual_premium: number | null
  }
  contact_kind: QuoteContactKind
  contact_label: string
  contact_basis: string
  touch_count: number
  /** Most recent contact-log entries, newest first. */
  recent_touches: QuoteTouchRow[]
}

export interface QuoteCounts {
  mine: number
  unowned: number
  other: number
  total: number
}

/** How many quotes each teammate (other than the caller) owns. */
export interface QuoteOwnerCount {
  id: string
  name: string
  count: number
}

export interface QuoteWorklist {
  items: QuoteItem[]
  counts: QuoteCounts
  /** Teammates who own quotes, most quotes first. */
  owners: QuoteOwnerCount[]
}

type CaseRow = {
  id: string
  customer_id: string | null
  producer_id: string | null
  agent_id: string | null
  status_entered_at: string | null
  follow_up_date: string | null
  touches: number | null
  quoted_carrier: string | null
  quoted_product_type: string | null
  face_amount: number | string | null
  annual_premium: number | string | null
  customers: { first_name: string | null; last_name: string | null; phone: string | null; email: string | null } | null
  producers: { first_name: string | null; last_name: string | null } | null
  agents: { first_name: string | null; last_name: string | null } | null
}

const CHUNK = 100

function num(v: number | string | null): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function fullName(p: { first_name: string | null; last_name: string | null } | null): string {
  if (!p) return ''
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim()
}

/** Read the live quote worklist for one producer and scope. */
export async function loadQuoteWorklist(
  supabase: SupabaseClient,
  params: { producerId: string; scope: QuoteScope; ownerId?: string | null },
): Promise<QuoteWorklist> {
  // Multiple FK paths exist between cases and customers, so the customer join
  // must carry the FK hint.
  const { data, error } = await supabase
    .from('cases')
    .select(
      `id, customer_id, producer_id, agent_id, status_entered_at, follow_up_date, touches,
       quoted_carrier, quoted_product_type, face_amount, annual_premium,
       customers!customer_id ( first_name, last_name, phone, email ),
       producers!producer_id ( first_name, last_name ),
       agents!agent_id ( first_name, last_name )`,
    )
    .eq('is_test', false)
    .eq('internal_status', 'quoted')
  if (error) throw new Error(`Quote worklist read failed: ${error.message}`)

  const allRows = ((data ?? []) as unknown as CaseRow[]).filter((r) => r.customer_id)
  const handsOff = await loadHandsOffCustomerIds(
    supabase,
    Array.from(new Set(allRows.map((r) => r.customer_id as string))),
  )
  const rows = allRows.filter((r) => !handsOff.has(r.customer_id as string))

  const counts: QuoteCounts = { mine: 0, unowned: 0, other: 0, total: rows.length }
  const ownerMap = new Map<string, QuoteOwnerCount>()
  for (const r of rows) {
    const o = ownershipOf(r.producer_id, params.producerId)
    if (o === 'mine') counts.mine += 1
    else if (o === 'unowned') counts.unowned += 1
    else {
      counts.other += 1
      const id = r.producer_id as string
      const prev = ownerMap.get(id)
      ownerMap.set(id, { id, name: fullName(r.producers) || 'A teammate', count: (prev?.count ?? 0) + 1 })
    }
  }
  const owners = Array.from(ownerMap.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  const scoped = rows.filter((r) => {
    const o = ownershipOf(r.producer_id, params.producerId)
    if (params.scope === 'mine') return o === 'mine'
    if (params.scope === 'unassigned') return o === 'unowned'
    return o === 'other' && (!params.ownerId || r.producer_id === params.ownerId)
  })
  const ids = scoped.map((r) => r.id)

  // Contact log and stage history, read only for the cases in scope.
  const touchesByCase = new Map<string, QuoteTouchRow[]>()
  const enteredFrom = new Map<string, string>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    const [touchRes, histRes] = await Promise.all([
      supabase
        .from('case_touches')
        .select('case_id, touch_type, notes, touched_at, touched_by')
        .in('case_id', chunk)
        .order('touched_at', { ascending: false }),
      supabase
        .from('case_status_history')
        .select('case_id, from_status, changed_at')
        .in('case_id', chunk)
        .eq('to_status', 'quoted')
        .order('changed_at', { ascending: false }),
    ])
    if (touchRes.error) throw new Error(`Quote touches read failed: ${touchRes.error.message}`)
    if (histRes.error) throw new Error(`Quote history read failed: ${histRes.error.message}`)
    for (const t of (touchRes.data ?? []) as (QuoteTouchRow & { case_id: string })[]) {
      const list = touchesByCase.get(t.case_id) ?? []
      list.push({ touch_type: t.touch_type, notes: t.notes, touched_at: t.touched_at, touched_by: t.touched_by })
      touchesByCase.set(t.case_id, list)
    }
    // Newest "became quoted" row per case wins (ordered newest first).
    for (const h of (histRes.data ?? []) as { case_id: string; from_status: string | null }[]) {
      if (!enteredFrom.has(h.case_id) && h.from_status) enteredFrom.set(h.case_id, h.from_status)
    }
  }

  const items: QuoteItem[] = scoped.map((r) => {
    const touches = touchesByCase.get(r.id) ?? []
    const read = classifyQuoteContact(touches, enteredFrom.get(r.id) ?? null)
    const lsp = fullName(r.agents)
    return {
      case_id: r.id,
      customer_id: r.customer_id as string,
      customer_name: fullName(r.customers) || 'Unnamed customer',
      phone: r.customers?.phone ?? null,
      email: r.customers?.email ?? null,
      ownership: ownershipOf(r.producer_id, params.producerId),
      owner_id: r.producer_id,
      owner_name: r.producer_id ? fullName(r.producers) || null : null,
      lsp_name: lsp || null,
      has_lsp: !!r.agent_id,
      quoted_at: r.status_entered_at,
      follow_up_date: r.follow_up_date,
      quote: {
        carrier: r.quoted_carrier,
        product_type: r.quoted_product_type,
        face_amount: num(r.face_amount),
        annual_premium: num(r.annual_premium),
      },
      contact_kind: read.kind,
      contact_label: read.label,
      contact_basis: read.basis,
      touch_count: r.touches ?? touches.length,
      recent_touches: touches.slice(0, 5),
    }
  })

  items.sort(compareQuotesForWork)
  return { items, counts, owners }
}

export interface QuoteTeamMember {
  id: string
  name: string
  /** True for producers who quote (primary on Quote follow-up). */
  primary: boolean
}

/**
 * The people a quote can be assigned to, or an appointment booked with: every
 * active producer routed to Quote follow-up (primary or support), producers who
 * quote first. Reading the routing table keeps test and inactive accounts out
 * without a name rule.
 */
export async function loadQuoteTeam(supabase: SupabaseClient): Promise<QuoteTeamMember[]> {
  const { data: wf, error: wfErr } = await supabase
    .from('work_functions')
    .select('id')
    .eq('canonical_key', 'quote_follow_up')
    .maybeSingle()
  if (wfErr) throw new Error(`Quote team read failed: ${wfErr.message}`)
  if (!wf) return []
  const { data, error } = await supabase
    .from('producer_work_functions')
    .select('assignment_type, producers!inner ( id, first_name, last_name, is_active )')
    .eq('work_function_id', wf.id)
    .is('project_id', null)
    .in('assignment_type', ['primary', 'support'])
  if (error) throw new Error(`Quote team read failed: ${error.message}`)
  const out = new Map<string, QuoteTeamMember>()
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

/** Counts only (no touches or history reads). Used by My Work. */
export async function countQuotes(
  supabase: SupabaseClient,
  producerId: string,
): Promise<QuoteCounts> {
  const { data, error } = await supabase
    .from('cases')
    .select('id, customer_id, producer_id')
    .eq('is_test', false)
    .eq('internal_status', 'quoted')
  if (error) throw new Error(`Quote count read failed: ${error.message}`)
  const all = ((data ?? []) as { customer_id: string | null; producer_id: string | null }[]).filter(
    (r) => r.customer_id,
  )
  const handsOff = await loadHandsOffCustomerIds(
    supabase,
    Array.from(new Set(all.map((r) => r.customer_id as string))),
  )
  const rows = all.filter((r) => !handsOff.has(r.customer_id as string))
  const counts: QuoteCounts = { mine: 0, unowned: 0, other: 0, total: rows.length }
  for (const r of rows) {
    const o = ownershipOf(r.producer_id, producerId)
    if (o === 'mine') counts.mine += 1
    else if (o === 'unowned') counts.unowned += 1
    else counts.other += 1
  }
  return counts
}
