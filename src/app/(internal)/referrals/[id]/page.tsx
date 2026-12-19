import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import { ReferralEditClient } from './ReferralEditClient'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export type StatusHistoryEntry = {
  id: string
  from_status: string | null
  to_status: string
  changed_at: string
}

export type ReferralDetail = {
  id: string
  customer_id: string
  agent_id: string | null
  agency_id: string
  internal_status: string
  created_at: string
  status_entered_at: string | null
  allstate_policy_number: string | null
  lost_reason_id: string | null
  appointment_date: string | null
  appointment_time: string | null
  follow_up_date: string | null
  face_amount: number | null
  quoted_carrier: string | null
  quoted_product_type: string | null
  annual_premium: number | null
  policy_number: string | null
  notes: string | null
  touches: number | null
  last_contact_at: string | null
  spiff_earned: boolean
  spiff_earned_at: string | null
  is_hot_lead: boolean
  is_owner_referral: boolean
  producer_id: string | null
  lead_source: string | null
  lsp_name: string | null
  lsp_email: string | null
  quote_notes: string | null
  household_members: {
    id: string
    first_name: string
    last_name: string
    date_of_birth: string | null
    gender: string | null
    tobacco_use: string | null
    height_ft: number | null
    height_in: number | null
    weight_lbs: number | null
    health_notes: string | null
    quoted_carrier: string | null
    quoted_product_type: string | null
    face_amount: number | null
    linked_case_id: string | null
  }[]
  customers: {
    first_name: string
    last_name: string
    phone: string | null
    email: string | null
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
    sms_opt_out: boolean
  } | null
  agencies: { name: string; display_name: string | null; contact_email: string | null; manager_email: string | null; use_manager_for_lsp_email: boolean } | null
  agents: { id: string; first_name: string; last_name: string; email: string | null } | null
  stage_translations: {
    agency_label: string
    tier: number
    is_active_case: boolean
    is_won: boolean
    is_lost: boolean
  } | null
}

export type NotInterestedReason = { id: string; internal_code: string; agency_label: string; sort_order: number; context: string }
export type Tier1Stage          = { id: string; internal_status: string; agency_label: string }
export type TouchLog      = { id: string; touch_type: string; notes: string | null; touched_at: string; touched_by: string | null }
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
export type AgentOption   = { id: string; first_name: string; last_name: string; email: string | null }
export type AgencyOption  = { id: string; name: string; display_name: string | null }
export type ProducerOption = { id: string; first_name: string; last_name: string }
export type SuspectedDuplicate = {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  agency_name: string | null
  case_count: number
}

export type NameDuplicate = {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  agency_name: string | null
  case_count: number
  referral_id: string | null
}

export type ReferralNote = {
  id:          string
  section:     'triage' | 'producer' | 'underwriting'
  author_name: string
  body:        string
  created_at:  string
}

export type OpenReview = {
  id:            string
  review_number: string | null
  review_type:   string | null
  status:        string
  assigned_to:   string | null
}

export type CustomerPolicy = {
  id:           string
  policy_number: string
  client_name:  string
  carrier:      string
  product_type: string | null
}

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
  return { title: c ? `${c.first_name} ${c.last_name}` : 'Referral' }
}

export default async function ReferralDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = createAdminClient()

  // Fetch case first so we have agency_id for the agents query
  const { data: caseData, error } = await supabase
    .from('cases')
    .select(`
      id, customer_id, agent_id, agency_id,
      internal_status, created_at, status_entered_at, appointment_date,
      allstate_policy_number, lost_reason_id, follow_up_date, appointment_time, face_amount, quoted_carrier, quoted_product_type, annual_premium, policy_number,
      household_members:case_household_members!case_id ( id, first_name, last_name, date_of_birth, gender, tobacco_use, height_ft, height_in, weight_lbs, health_notes, quoted_carrier, quoted_product_type, face_amount, linked_case_id ),
      notes, touches, last_contact_at, spiff_earned, spiff_earned_at, is_hot_lead, is_owner_referral, producer_id, lead_source, lsp_name, lsp_email, quote_notes, suspected_duplicate_customer_id,
      customers!customer_id ( first_name, last_name, phone, email, street, city, state, zip, date_of_birth, marital_status, gender, tobacco_use, height_ft, height_in, weight_lbs, health_notes, preferred_language, customer_group_id, sms_opt_out ),
      agencies ( name, display_name, contact_email, manager_email, use_manager_for_lsp_email ),
      agents ( id, first_name, last_name, email ),
      stage_translations ( agency_label, tier, is_active_case, is_won, is_lost )
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Referral fetch error:', error)
    return (
      <div className="p-8 text-red-400 text-sm">
        Failed to load referral: {(error as { message?: string }).message ?? JSON.stringify(error)}
      </div>
    )
  }
  if (!caseData) notFound()

  const cd = caseData as unknown as ReferralDetail

  const householdId        = (cd.customers as unknown as { customer_group_id: string | null } | null)?.customer_group_id ?? null
  const suspectedDupId     = (cd as unknown as { suspected_duplicate_customer_id: string | null }).suspected_duplicate_customer_id ?? null

  const [{ data: stages }, { data: touchLog }, { data: agentsList }, { data: agenciesList }, { data: statusHistory }, { data: producersList }, { data: householdMembers }, dupResult, { data: notInterestedReasons }] = await Promise.all([
    supabase
      .from('stage_translations')
      .select('id, internal_status, agency_label')
      .in('tier', [1, 2])
      .order('tier')
      .order('stage_order'),
    supabase
      .from('case_touches')
      .select('id, touch_type, notes, touched_at, touched_by')
      .eq('case_id', id)
      .order('touched_at', { ascending: false }),
    supabase
      .from('agents')
      .select('id, first_name, last_name, email')
      .eq('agency_id', cd.agency_id)
      .order('first_name'),
    supabase
      .from('agencies')
      .select('id, name, display_name')
      .eq('is_active', true)
      .order('name'),
    supabase
      .from('case_status_history')
      .select('id, from_status, to_status, changed_at')
      .eq('case_id', id)
      .order('changed_at', { ascending: false }),
    supabase
      .from('producers')
      .select('id, first_name, last_name')
      .eq('is_active', true)
      .order('first_name'),
    householdId
      ? supabase
          .from('customers')
          .select('id, first_name, last_name, phone, customer_group_id, cases ( id, internal_status, stage_translations ( agency_label, tier, is_won, is_lost ) )')
          .eq('customer_group_id', householdId)
          .neq('id', cd.customer_id)
          .eq('is_test', false)
      : Promise.resolve({ data: [] }),
    suspectedDupId
      ? supabase
          .from('customers')
          .select('id, first_name, last_name, phone, agencies ( name, display_name )')
          .eq('id', suspectedDupId)
          .single()
      : Promise.resolve({ data: null }),
    supabase
      .from('lost_reasons')
      .select('id, internal_code, agency_label, sort_order, context')
      .order('sort_order'),
  ])

  // Fetch referral notes (stored as case_id in customer_notes)
  const { data: notesRaw } = await supabase
    .from('customer_notes')
    .select('id, section, author_name, body, created_at, edited_at, edited_by_name')
    .eq('case_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  const referralNotes: ReferralNote[] = (notesRaw ?? []) as ReferralNote[]

  // Fetch open policy reviews for this customer so the referral page can surface them
  const { data: openReviewsRaw } = await supabase
    .from('policy_reviews')
    .select('id, review_number, review_type, status, assigned_to')
    .eq('customer_id', cd.customer_id)
    .eq('status', 'prep')
    .order('created_at', { ascending: false })
    .limit(5)
  const openReviews: OpenReview[] = (openReviewsRaw ?? []) as OpenReview[]

  // Fetch the customer's existing policies so the referral can offer "Create Review" for one
  const { data: customerPoliciesRaw } = await supabase
    .from('service_policies')
    .select('id, policy_number, client_name, carrier, product_type')
    .eq('customer_id', cd.customer_id)
    .eq('is_test', false)
    .order('face_amount', { ascending: false, nullsFirst: false })
    .limit(10)
  const customerPolicies: CustomerPolicy[] = (customerPoliciesRaw ?? []) as CustomerPolicy[]

  // Shape suspected duplicate (phone-based, flagged at intake)
  type RawDup = { id: string; first_name: string; last_name: string; phone: string | null; agencies: { name: string; display_name: string | null } | null }
  const rawDup = dupResult?.data as unknown as RawDup | null
  let suspectedDuplicate: SuspectedDuplicate | null = null
  if (rawDup) {
    const { count: dupCaseCount } = await supabase
      .from('cases')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', rawDup.id)
      .eq('is_test', false)
    suspectedDuplicate = {
      id:          rawDup.id,
      first_name:  rawDup.first_name,
      last_name:   rawDup.last_name,
      phone:       rawDup.phone,
      agency_name: rawDup.agencies?.display_name ?? rawDup.agencies?.name ?? null,
      case_count:  dupCaseCount ?? 0,
    }
  }

  // Name-based duplicate search — find other customers with same first+last name
  const nameDuplicates: NameDuplicate[] = []
  if (cd.customers) {
    const firstName3 = cd.customers.first_name.trim().slice(0, 3)
    const { data: nameMatches } = await supabase
      .from('customers')
      .select('id, first_name, last_name, phone, agencies ( name, display_name ), cases ( id )')
      .ilike('first_name', `${firstName3}%`)
      .ilike('last_name',  cd.customers.last_name.trim())
      .neq('id', cd.customer_id)
      .eq('is_test', false)
      .limit(5)

    for (const m of (nameMatches ?? []) as unknown as (RawDup & { cases: { id: string }[] })[]) {
      // Skip if already flagged as the phone-based suspected duplicate
      if (suspectedDuplicate && m.id === suspectedDuplicate.id) continue
      nameDuplicates.push({
        id:          m.id,
        first_name:  m.first_name,
        last_name:   m.last_name,
        phone:       m.phone,
        agency_name: m.agencies?.display_name ?? m.agencies?.name ?? null,
        case_count:  Array.isArray(m.cases) ? m.cases.length : 0,
        referral_id: Array.isArray(m.cases) && m.cases.length > 0 ? m.cases[0].id : null,
      })
    }
  }

  // Shape household members for the card
  type RawMember = {
    id: string; first_name: string; last_name: string; phone: string | null; customer_group_id: string | null
    cases: { id: string; internal_status: string; stage_translations: { agency_label: string; tier: number; is_won: boolean; is_lost: boolean } | null }[]
  }
  const shapedMembers: HouseholdMember[] = ((householdMembers ?? []) as unknown as RawMember[]).map(m => {
    const latestCase = m.cases?.[0] ?? null
    return {
      id: m.id, first_name: m.first_name, last_name: m.last_name,
      phone: m.phone, customer_group_id: m.customer_group_id,
      latest_case: latestCase ? {
        id: latestCase.id,
        internal_status: latestCase.internal_status,
        agency_label: latestCase.stage_translations?.agency_label ?? null,
        is_won:  latestCase.stage_translations?.is_won  ?? false,
        is_lost: latestCase.stage_translations?.is_lost ?? false,
        is_referral: (latestCase.stage_translations?.tier ?? 1) === 1,
      } : null,
    }
  })

  return (
    <ReferralEditClient
      referral={cd}
      stages={(stages as unknown as Tier1Stage[]) ?? []}
      touchLog={(touchLog as unknown as TouchLog[]) ?? []}
      agentsList={(agentsList as unknown as AgentOption[]) ?? []}
      agenciesList={(agenciesList as unknown as AgencyOption[]) ?? []}
      statusHistory={(statusHistory as unknown as StatusHistoryEntry[]) ?? []}
      producersList={(producersList as unknown as ProducerOption[]) ?? []}
      householdId={householdId}
      householdMembers={shapedMembers}
      suspectedDuplicate={suspectedDuplicate}
      nameDuplicates={nameDuplicates}
      notInterestedReasons={(notInterestedReasons as unknown as NotInterestedReason[]) ?? []}
      initialNotes={referralNotes}
      openReviews={openReviews}
      customerPolicies={customerPolicies}
    />
  )
}
