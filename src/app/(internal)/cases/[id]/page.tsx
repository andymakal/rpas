import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import CaseEditClient from './CaseEditClient'

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> }
): Promise<Metadata> {
  const { id } = await params
  const supabase = createAdminClient()
  const { data } = await supabase
    .from('cases')
    .select('customers(first_name, last_name)')
    .eq('id', id)
    .single()
  const c = (data as { customers: { first_name: string; last_name: string } | null } | null)?.customers
  const name = c ? `${c.first_name} ${c.last_name}` : 'Case Detail'
  return { title: name }
}

export const dynamic = 'force-dynamic'

export type CaseDetail = {
  id: string
  internal_status: string
  created_at: string
  status_entered_at: string | null
  updated_at: string | null
  policy_number: string | null
  face_amount: number | null
  annual_premium: number | null
  follow_up_date: string | null
  lead_source: string | null
  notes: string | null
  appointment_date: string | null
  appointment_time: string | null
  touches: number | null
  last_contact_at: string | null
  placed_at: string | null
  submitted_at: string | null
  is_hot_lead: boolean
  is_imported: boolean
  agency_id: string | null
  customer_id: string | null
  agent_id: string | null
  producer_id: string | null
  producers: { first_name: string; last_name: string } | null
  customers: {
    first_name: string
    last_name: string
    email: string | null
    phone: string | null
    street: string | null
    city: string | null
    state: string | null
    zip: string | null
    date_of_birth: string | null
    marital_status: string | null
    gender: string | null
    tobacco_use: string | null
    height_ft: number | null
    height_in: number | null
    weight_lbs: number | null
    health_notes: string | null
    preferred_language: string | null
    customer_group_id: string | null
  } | null
  agencies: { id: string; name: string; display_name: string | null; slug: string } | null
  agents: { first_name: string; last_name: string; email: string | null } | null
  stage_translations: {
    agency_label: string
    tier: number
    is_active_case: boolean
    is_won: boolean
    is_lost: boolean
    is_snoozed: boolean
  } | null
  products: {
    id: string
    name: string
    carriers: { id: string; short_name: string } | null
  } | null
  table_rating: number | null
  is_1035:                    boolean | null
  exchange_carrier:           string | null
  exchange_policy_number:     string | null
  exchange_product_type:      string | null
  exchange_cash_value:        number | null
  exchange_cost_basis:        number | null
  exchange_surrender_charges: number | null
  exchange_net_transfer:      number | null
  rate_classes: { id: string; name: string } | null
  premium_modes: { id: string; name: string } | null
  lost_reasons: { id: string; agency_label: string } | null
  snooze_reasons: { id: string; agency_label: string } | null
  replaced_by_case_id: string | null
  replaces_case_id: string | null
  owner_is_insured: boolean
  owner_customer_id: string | null
  owner_first_name: string | null
  owner_last_name: string | null
  owner_customers: { id: string; first_name: string; last_name: string } | null
  case_pending_requirements: {
    id: string
    pending_requirement_id: string
    resolved_at: string | null
    ordered_at: string | null
    scheduled_at: string | null
    completed_at: string | null
    agent_action_needed: boolean
    pending_requirements: { name: string } | null
  }[]
}

export type HouseholdMember = {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  customer_group_id: string | null
  latest_case: {
    id: string
    internal_status: string
    agency_label: string | null
    is_won: boolean
    is_lost: boolean
    is_referral: boolean
  } | null
}

export type StageLookup = { id: string; internal_status: string; agency_label: string; tier: number; is_won: boolean; is_lost: boolean; is_snoozed: boolean; is_active_case: boolean }
export type AgencyLookup = { id: string; name: string; display_name: string | null }
export type AgentOption  = { id: string; first_name: string; last_name: string; email: string | null }
export type ProducerOption = { id: string; first_name: string; last_name: string }
export type ProductLookup = { id: string; name: string; carrier_id: string | null; gdc_multiplier: number; carriers: { short_name: string } | null }
export type RateClassLookup = { id: string; name: string }
export type PremiumModeLookup = { id: string; name: string; modal_factor: number | null }
export type LostReasonLookup = { id: string; agency_label: string }
export type SnoozeReasonLookup = { id: string; agency_label: string }
export type PendingRequirementLookup = { id: string; name: string; sort_order: number; has_date_fields: boolean }
export type TouchLog = { id: string; touch_type: string; notes: string | null; touched_at: string; touched_by: string | null }
export type StatusHistoryEntry = { id: string; from_status: string | null; to_status: string; changed_at: string }
export type SiblingCase = {
  id: string
  internal_status: string
  face_amount: number | null
  annual_premium: number | null
  policy_number: string | null
  products: { name: string; carriers: { short_name: string } | null } | null
  stage_translations: { agency_label: string; is_won: boolean; is_lost: boolean } | null
}

export type LinkedCase = {
  id: string
  internal_status: string
  face_amount: number | null
  annual_premium: number | null
  products: { name: string; carriers: { short_name: string } | null } | null
  stage_translations: { agency_label: string; is_won: boolean; is_lost: boolean } | null
}

export type CaseNote = {
  id:          string
  section:     'triage' | 'producer' | 'underwriting'
  author_name: string
  body:        string
  created_at:  string
}

export default async function CaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = createAdminClient()

  const [
    { data: caseData, error: caseError },
    { data: stages },
    { data: agencies },
    { data: products },
    { data: rateClasses },
    { data: premiumModes },
    { data: lostReasons },
    { data: snoozeReasons },
    { data: pendingRequirements },
    { data: touchLog },
    { data: statusHistory },
    { data: producersList },
  ] = await Promise.all([
    supabase
      .from('cases')
      .select(`
        id, internal_status, created_at, status_entered_at, updated_at,
        policy_number, face_amount, annual_premium, follow_up_date, lead_source, notes,
        appointment_date, appointment_time, touches, last_contact_at, placed_at, submitted_at, table_rating, is_hot_lead, is_imported,
        is_1035, exchange_carrier, exchange_policy_number, exchange_product_type,
        exchange_cash_value, exchange_cost_basis, exchange_surrender_charges, exchange_net_transfer,
        agency_id, customer_id, agent_id, producer_id,
        replaced_by_case_id, replaces_case_id,
        owner_is_insured, owner_customer_id, owner_first_name, owner_last_name,
        customers!customer_id ( first_name, last_name, email, phone, street, city, state, zip, date_of_birth, marital_status, gender, tobacco_use, height_ft, height_in, weight_lbs, health_notes, preferred_language, customer_group_id ),
        owner_customers:customers!owner_customer_id ( id, first_name, last_name ),
        agencies ( id, name, display_name, slug ),
        agents ( first_name, last_name, email ),
        producers ( first_name, last_name ),
        stage_translations ( agency_label, tier, is_active_case, is_won, is_lost, is_snoozed ),
        products ( id, name, carriers ( id, short_name ) ),
        rate_classes ( id, name ),
        premium_modes ( id, name ),
        lost_reasons ( id, agency_label ),
        snooze_reasons ( id, agency_label ),
        case_pending_requirements ( id, pending_requirement_id, resolved_at, ordered_at, scheduled_at, completed_at, agent_action_needed, pending_requirements ( name ) )
      `)
      .eq('id', id)
      .single(),
    supabase
      .from('stage_translations')
      .select('id, internal_status, agency_label, tier, is_won, is_lost, is_snoozed, is_active_case')
      .order('tier')
      .order('stage_order'),
    supabase
      .from('agencies')
      .select('id, name, display_name')
      .eq('is_active', true)
      .eq('is_test', false)
      .order('name'),
    supabase
      .from('products')
      .select('id, name, carrier_id, gdc_multiplier, carriers ( short_name )')
      .order('name'),
    supabase
      .from('rate_classes')
      .select('id, name')
      .order('sort_order'),
    supabase
      .from('premium_modes')
      .select('id, name, modal_factor')
      .order('sort_order'),
    supabase
      .from('lost_reasons')
      .select('id, agency_label')
      .order('sort_order'),
    supabase
      .from('snooze_reasons')
      .select('id, agency_label')
      .order('sort_order'),
    supabase
      .from('pending_requirements')
      .select('id, name, sort_order, has_date_fields')
      .order('sort_order'),
    supabase
      .from('case_touches')
      .select('id, touch_type, notes, touched_at, touched_by')
      .eq('case_id', id)
      .order('touched_at', { ascending: false }),
    supabase
      .from('case_status_history')
      .select('id, from_status, to_status, changed_at')
      .eq('case_id', id)
      .order('changed_at', { ascending: false }),
    supabase
      .from('producers')
      .select('id, first_name, last_name')
      .order('first_name'),
  ])

  if (caseError || !caseData) {
    notFound()
  }

  const cd = caseData as unknown as CaseDetail

  // Fetch linked replacement cases (replaced_by and replaces)
  const linkedCaseSelect = `
    id, internal_status, face_amount, annual_premium,
    products ( name, carriers ( short_name ) ),
    stage_translations ( agency_label, is_won, is_lost )
  `
  const [{ data: replacedByRaw }, { data: replacesRaw }] = await Promise.all([
    cd.replaced_by_case_id
      ? supabase.from('cases').select(linkedCaseSelect).eq('id', cd.replaced_by_case_id).single()
      : Promise.resolve({ data: null }),
    cd.replaces_case_id
      ? supabase.from('cases').select(linkedCaseSelect).eq('id', cd.replaces_case_id).single()
      : Promise.resolve({ data: null }),
  ])

  // Fetch sibling cases (same customer, different case)
  const { data: siblings } = cd.customer_id
    ? await supabase
        .from('cases')
        .select(`
          id, internal_status, face_amount, annual_premium, policy_number,
          products ( name, carriers ( short_name ) ),
          stage_translations ( agency_label, is_won, is_lost )
        `)
        .eq('customer_id', cd.customer_id)
        .neq('id', id)
        .eq('is_test', false)
        .order('created_at', { ascending: false })
    : { data: [] }

  const householdId = cd.customers?.customer_group_id ?? null

  const { data: householdRaw } = householdId
    ? await supabase
        .from('customers')
        .select('id, first_name, last_name, phone, customer_group_id, cases ( id, internal_status, stage_translations ( agency_label, tier, is_won, is_lost ) )')
        .eq('customer_group_id', householdId)
        .neq('id', cd.customer_id ?? '')
        .eq('is_test', false)
    : { data: [] }

  type RawHHMember = {
    id: string; first_name: string; last_name: string; phone: string | null; customer_group_id: string | null
    cases: { id: string; internal_status: string; stage_translations: { agency_label: string; tier: number; is_won: boolean; is_lost: boolean } | null }[]
  }
  const householdMembers: HouseholdMember[] = ((householdRaw ?? []) as unknown as RawHHMember[]).map(m => {
    const lc = m.cases?.[0] ?? null
    return {
      id: m.id, first_name: m.first_name, last_name: m.last_name,
      phone: m.phone, customer_group_id: m.customer_group_id,
      latest_case: lc ? {
        id: lc.id, internal_status: lc.internal_status,
        agency_label: lc.stage_translations?.agency_label ?? null,
        is_won:  lc.stage_translations?.is_won  ?? false,
        is_lost: lc.stage_translations?.is_lost ?? false,
        is_referral: (lc.stage_translations?.tier ?? 1) === 1,
      } : null,
    }
  })

  // Fetch all agents — agency_id is not reliably populated on imported records,
  // so filtering by it causes the dropdown to show empty. All agents list is small.
  const { data: agentsList } = await supabase
    .from('agents')
    .select('id, first_name, last_name, email')
    .order('first_name')

  // Fetch case notes
  const { data: notesRaw } = await supabase
    .from('customer_notes')
    .select('id, section, author_name, body, created_at, edited_at, edited_by_name')
    .eq('case_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  const caseNotes: CaseNote[] = (notesRaw ?? []) as CaseNote[]

  const sortedProducts = ((products ?? []) as unknown as ProductLookup[]).sort((a, b) => {
    const aKey = (a.carriers?.short_name ? `${a.carriers.short_name} ${a.name}` : `zzz ${a.name}`).toLowerCase()
    const bKey = (b.carriers?.short_name ? `${b.carriers.short_name} ${b.name}` : `zzz ${b.name}`).toLowerCase()
    return aKey.localeCompare(bKey)
  })

  return (
    <CaseEditClient
      caseData={cd}
      stages={(stages as unknown as StageLookup[]) ?? []}
      agencies={(agencies as unknown as AgencyLookup[]) ?? []}
      agentsList={(agentsList as unknown as AgentOption[]) ?? []}
      producersList={(producersList as unknown as ProducerOption[]) ?? []}
      products={(sortedProducts as unknown as ProductLookup[]) ?? []}
      rateClasses={(rateClasses as unknown as RateClassLookup[]) ?? []}
      premiumModes={(premiumModes as unknown as PremiumModeLookup[]) ?? []}
      lostReasons={(lostReasons as unknown as LostReasonLookup[]) ?? []}
      snoozeReasons={(snoozeReasons as unknown as SnoozeReasonLookup[]) ?? []}
      pendingRequirements={(pendingRequirements as unknown as PendingRequirementLookup[]) ?? []}
      touchLog={(touchLog as unknown as TouchLog[]) ?? []}
      statusHistory={(statusHistory as unknown as StatusHistoryEntry[]) ?? []}
      siblingCases={(siblings as unknown as SiblingCase[]) ?? []}
      replacedByCase={(replacedByRaw as unknown as LinkedCase) ?? null}
      replacesCase={(replacesRaw as unknown as LinkedCase) ?? null}
      householdId={householdId}
      householdMembers={householdMembers}
      initialNotes={caseNotes}
    />
  )
}
