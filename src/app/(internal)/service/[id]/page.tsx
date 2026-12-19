import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import { ServiceRequestClient } from './ServiceRequestClient'
import { DOCUMENTS_BUCKET } from '@/lib/projects/review-1035'

export const dynamic = 'force-dynamic'

export type ServiceRequestDetail = {
  id: string
  sr_number: string | null
  request_type: string
  workflow_status: string
  date_received: string
  date_resolved: string | null
  notes: string | null
  created_at: string
  updated_at: string
  service_policies: {
    id: string
    client_name: string
    policy_number: string
    carrier: string
    product_type: string | null
    issue_date: string | null
    term_length: string | null
    face_amount: number | null
    annual_premium: number | null
    premium_mode: string | null
    rate_class: string | null
    sa_status: string
    notes: string | null
    agency_id: string | null
    agent_id: string | null
    customer_id: string | null
    agencies: { id: string; name: string; display_name: string | null } | null
    agents: { id: string; first_name: string; last_name: string } | null
    customers: { id: string; first_name: string; last_name: string; phone: string | null; email: string | null } | null
  } | null
}

export type AgencyOption = { id: string; name: string; display_name: string | null }
export type AgentOption  = { id: string; first_name: string; last_name: string; agency_id: string | null }
export type SRNote = {
  id:          string
  section:     'triage' | 'producer' | 'underwriting'
  author_name: string
  body:        string
  created_at:  string
}

export type RelatedReview = {
  id:             string
  review_number:  string | null
  review_type:    string | null
  status:         string
  scheduled_date: string | null
}

export type CarrierFormLink = {
  id:           string
  form_number:  string | null
  form_name:    string
  description:  string | null
  sr_types:     string[] | null
  is_fillable:  boolean
  fill_handler: string | null
  downloadUrl:  string | null
}

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> }
): Promise<Metadata> {
  const { id } = await params
  const supabase = createAdminClient()
  const { data } = await supabase
    .from('service_requests')
    .select('sr_number, service_policies(client_name)')
    .eq('id', id)
    .single()
  const sr   = data as { sr_number: string | null; service_policies: { client_name: string } | null } | null
  const name = sr?.service_policies?.client_name ?? 'Service Request'
  return { title: sr?.sr_number ? `${sr.sr_number} — ${name}` : name }
}

export default async function ServiceRequestPage(
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const auth = await createClient()
  const { data: { user } } = await auth.auth.getUser()
  if (!user) redirect('/login')

  const supabase = createAdminClient()

  const [{ data: sr }, { data: agencies }, { data: agents }] = await Promise.all([
    supabase
      .from('service_requests')
      .select(`
        id, sr_number, request_type, workflow_status,
        date_received, date_resolved, notes, created_at, updated_at,
        service_policies (
          id, client_name, policy_number, carrier, product_type,
          issue_date, term_length, face_amount, annual_premium,
          premium_mode, rate_class, sa_status, notes,
          agency_id, agent_id, customer_id,
          agencies ( id, name, display_name ),
          agents ( id, first_name, last_name ),
          customers!customer_id ( id, first_name, last_name, phone, email )
        )
      `)
      .eq('id', id)
      .single(),
    supabase
      .from('agencies')
      .select('id, name, display_name')
      .eq('is_active', true)
      .order('name'),
    supabase
      .from('agents')
      .select('id, first_name, last_name, agency_id')
      .order('first_name'),
  ])

  if (!sr) notFound()

  const customerId = (sr as unknown as { service_policies?: { customer_id?: string | null } }).service_policies?.customer_id ?? null

  const [{ data: notesRaw }, { data: relatedReviewsRaw }] = await Promise.all([
    supabase
      .from('customer_notes')
      .select('id, section, author_name, body, created_at, edited_at, edited_by_name')
      .eq('service_request_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    customerId
      ? supabase
          .from('policy_reviews')
          .select('id, review_number, review_type, status, scheduled_date')
          .eq('customer_id', customerId)
          .not('status', 'in', '("complete")')
          .order('created_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
  ])

  const srNotes: SRNote[]             = (notesRaw ?? []) as SRNote[]
  const relatedReviews: RelatedReview[] = (relatedReviewsRaw ?? []) as RelatedReview[]

  // ── Carrier forms ─────────────────────────────────────────────────────────
  const srDetail = sr as unknown as ServiceRequestDetail
  const carrierText  = srDetail.service_policies?.carrier ?? null
  const requestType  = srDetail.request_type ?? null
  let carrierForms: CarrierFormLink[] = []

  if (carrierText) {
    const { data: matchedCarrier } = await supabase
      .from('carriers')
      .select('id')
      .ilike('short_name', carrierText)
      .eq('is_active', true)
      .maybeSingle()

    if (matchedCarrier) {
      const { data: formsRaw } = await supabase
        .from('carrier_forms')
        .select('id, form_number, form_name, description, sr_types, is_fillable, fill_handler, file_url')
        .eq('carrier_id', matchedCarrier.id)
        .eq('is_current', true)
        .order('form_name')

      if (formsRaw) {
        const relevant = formsRaw.filter(f =>
          !f.sr_types || f.sr_types.length === 0 ||
          (requestType && f.sr_types.includes(requestType))
        )

        carrierForms = await Promise.all(relevant.map(async f => {
          let downloadUrl: string | null = null
          if (f.file_url) {
            const { data: signed } = await supabase.storage
              .from(DOCUMENTS_BUCKET)
              .createSignedUrl(f.file_url, 1800)
            downloadUrl = signed?.signedUrl ?? null
          }
          return {
            id:           f.id,
            form_number:  f.form_number,
            form_name:    f.form_name,
            description:  f.description,
            sr_types:     f.sr_types,
            is_fillable:  f.is_fillable,
            fill_handler: f.fill_handler,
            downloadUrl,
          } satisfies CarrierFormLink
        }))
      }
    }
  }

  return (
    <div className="p-8">
      <div className="max-w-5xl mx-auto">
        <ServiceRequestClient
          sr={srDetail}
          agencies={(agencies as AgencyOption[]) ?? []}
          agents={(agents as AgentOption[]) ?? []}
          initialNotes={srNotes}
          relatedReviews={relatedReviews}
          carrierForms={carrierForms}
        />
      </div>
    </div>
  )
}
