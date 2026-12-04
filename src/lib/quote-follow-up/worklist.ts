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
import { ageSinceQuote, insuranceAge, type AgeSinceQuote } from './insurance-age'

/**
 * The stages that are quote follow-up work: 'quoted' (Quote provided) and
 * 'quote_no_contact' (Quote: Following Up, a follow-up call that did not
 * connect). Both stay on the list until a person decides the outcome.
 */
export const QUOTE_STAGES = ['quoted', 'quote_no_contact'] as const

export function isQuoteStage(s: string | null | undefined): boolean {
  return s === 'quoted' || s === 'quote_no_contact'
}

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

/** The facts our quoting software needs to re-run a quote. Ages only: the full
 * date of birth is shown (and corrected) on the Customer Contact Card. */
export interface RequoteFacts {
  /** Rated age (nearest birthday) then and now; null without an exact DOB. */
  age: AgeSinceQuote | null
  /** True when the DOB on file is partial (month/year or year only). */
  dob_partial: boolean
  gender: string | null
  tobacco: string | null
  height: string | null
  weight_lbs: number | null
  state: string | null
  health_notes: string | null
}

/** Another person on the same quote (spouse, child...). */
export interface QuoteHouseholdMember {
  name: string
  age: number | null
  gender: string | null
  tobacco: string | null
  carrier: string | null
  product_type: string | null
  face_amount: number | null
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
  lsp_email: string | null
  has_lsp: boolean
  /** The partner agency that referred the customer. */
  agency_name: string | null
  requote: RequoteFacts
  household: QuoteHouseholdMember[]
  quoted_at: string | null
  follow_up_date: string | null
  /** 'quoted' or 'quote_no_contact', and its display label. */
  stage: string
  stage_label: string | null
  quote: {
    carrier: string | null
    product_type: string | null
    face_amount: number | null
    /** The premium entered on the quote step. Stored in cases.annual_premium,
     * but the quote step records a MODAL amount without its mode, so it is
     * shown as quoted, never labelled annual. */
    premium: number | null
    /** Free-text notes from the quote step (multiple options quoted, etc.). */
    notes: string | null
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
  internal_status: string
  customer_id: string | null
  producer_id: string | null
  agent_id: string | null
  lsp_name: string | null
  lsp_email: string | null
  quote_notes: string | null
  stage_translations: { agency_label: string | null } | null
  status_entered_at: string | null
  follow_up_date: string | null
  touches: number | null
  quoted_carrier: string | null
  quoted_product_type: string | null
  face_amount: number | string | null
  annual_premium: number | string | null
  customers: {
    first_name: string | null
    last_name: string | null
    phone: string | null
    email: string | null
    date_of_birth: string | null
    date_of_birth_approx: string | null
    gender: string | null
    tobacco_use: string | null
    height_ft: number | null
    height_in: number | null
    weight_lbs: number | null
    state: string | null
    health_notes: string | null
  } | null
  producers: { first_name: string | null; last_name: string | null } | null
  agents: { first_name: string | null; last_name: string | null; email: string | null } | null
  agencies: { name: string | null; display_name: string | null } | null
}

type HouseholdRow = {
  case_id: string
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  gender: string | null
  tobacco_use: string | null
  quoted_carrier: string | null
  quoted_product_type: string | null
  face_amount: number | string | null
}

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function heightText(ft: number | null, inch: number | null): string | null {
  if (ft == null && inch == null) return null
  return `${ft ?? 0}' ${inch ?? 0}"`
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
      `id, internal_status, customer_id, producer_id, agent_id, lsp_name, lsp_email, quote_notes,
       status_entered_at, follow_up_date, touches,
       quoted_carrier, quoted_product_type, face_amount, annual_premium,
       stage_translations ( agency_label ),
       customers!customer_id ( first_name, last_name, phone, email, date_of_birth, date_of_birth_approx,
         gender, tobacco_use, height_ft, height_in, weight_lbs, state, health_notes ),
       producers!producer_id ( first_name, last_name ),
       agents!agent_id ( first_name, last_name, email ),
       agencies!agency_id ( name, display_name )`,
    )
    .eq('is_test', false)
    .in('internal_status', [...QUOTE_STAGES])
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
  const householdByCase = new Map<string, HouseholdRow[]>()
  const enteredFrom = new Map<string, string>()
  // When the quote was given: the newest move INTO 'quoted'. Not
  // status_entered_at, which a no-contact follow-up resets.
  const quotedOn = new Map<string, string>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    const [touchRes, histRes, hhRes] = await Promise.all([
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
      supabase
        .from('case_household_members')
        .select('case_id, first_name, last_name, date_of_birth, gender, tobacco_use, quoted_carrier, quoted_product_type, face_amount')
        .in('case_id', chunk),
    ])
    if (touchRes.error) throw new Error(`Quote touches read failed: ${touchRes.error.message}`)
    if (histRes.error) throw new Error(`Quote history read failed: ${histRes.error.message}`)
    if (hhRes.error) throw new Error(`Quote household read failed: ${hhRes.error.message}`)
    for (const h of (hhRes.data ?? []) as HouseholdRow[]) {
      const list = householdByCase.get(h.case_id) ?? []
      list.push(h)
      householdByCase.set(h.case_id, list)
    }
    for (const t of (touchRes.data ?? []) as (QuoteTouchRow & { case_id: string })[]) {
      const list = touchesByCase.get(t.case_id) ?? []
      list.push({ touch_type: t.touch_type, notes: t.notes, touched_at: t.touched_at, touched_by: t.touched_by })
      touchesByCase.set(t.case_id, list)
    }
    // Newest "became quoted" row per case wins (ordered newest first).
    for (const h of (histRes.data ?? []) as { case_id: string; from_status: string | null; changed_at: string | null }[]) {
      if (!enteredFrom.has(h.case_id) && h.from_status) enteredFrom.set(h.case_id, h.from_status)
      if (!quotedOn.has(h.case_id) && h.changed_at) quotedOn.set(h.case_id, h.changed_at)
    }
  }

  const today = todayIso()
  const items: QuoteItem[] = scoped.map((r) => {
    const c = r.customers
    // While still 'quoted', status_entered_at IS the quote date. Once a no-contact
    // follow-up has moved it on, status_entered_at is that move, so without a
    // 'quoted' history row (imported quotes) the quote date is unknown.
    const quotedAt = quotedOn.get(r.id) ?? (r.internal_status === 'quoted' ? r.status_entered_at : null)
    const touches = touchesByCase.get(r.id) ?? []
    const read = classifyQuoteContact(touches, enteredFrom.get(r.id) ?? null)
    // The referring LSP: the linked agent record when there is one, otherwise the
    // name/email captured at intake (cases.lsp_name / lsp_email).
    const lsp = fullName(r.agents) || (r.lsp_name ?? '').trim()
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
      lsp_email: r.agents?.email ?? r.lsp_email ?? null,
      has_lsp: !!r.agent_id || !!lsp || !!r.lsp_email,
      agency_name: r.agencies?.display_name || r.agencies?.name || null,
      requote: {
        age: ageSinceQuote(c?.date_of_birth, quotedAt, today),
        dob_partial: !c?.date_of_birth && !!c?.date_of_birth_approx,
        gender: c?.gender ?? null,
        tobacco: c?.tobacco_use ?? null,
        height: heightText(c?.height_ft ?? null, c?.height_in ?? null),
        weight_lbs: c?.weight_lbs ?? null,
        state: c?.state ?? null,
        health_notes: c?.health_notes ?? null,
      },
      household: (householdByCase.get(r.id) ?? []).map((h) => ({
        name: fullName(h) || 'Household member',
        age: insuranceAge(h.date_of_birth, today),
        gender: h.gender,
        tobacco: h.tobacco_use,
        carrier: h.quoted_carrier,
        product_type: h.quoted_product_type,
        face_amount: num(h.face_amount),
      })),
      quoted_at: quotedAt,
      follow_up_date: r.follow_up_date,
      stage: r.internal_status,
      stage_label: r.stage_translations?.agency_label ?? null,
      quote: {
        carrier: r.quoted_carrier,
        product_type: r.quoted_product_type,
        face_amount: num(r.face_amount),
        premium: num(r.annual_premium),
        notes: r.quote_notes?.trim() || null,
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
    .in('internal_status', [...QUOTE_STAGES])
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
