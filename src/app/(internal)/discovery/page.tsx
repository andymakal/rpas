import type { Metadata } from 'next'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink } from '@/components/workflow'
import { createAdminClient } from '@/lib/supabase/admin'
import { DiscoveryClient, type ReferralOption } from './DiscoveryClient'

export const metadata: Metadata = { title: 'Discovery' }
export const dynamic = 'force-dynamic'

/** Referrals still being worked, newest first: the people discovery is taken for. */
const OPEN_STAGES = [
  'triage',
  'active_referral',
  'lsp_contact_needed',
  'appointment_set',
  'quoted',
  'quote_no_contact',
] as const

/**
 * Discovery: take a short, structured discovery on a referral and see what has
 * already been recorded. This is where the Discovery panel is first used; the
 * Triage workbench will embed the same panel. Gated to internal staff by the
 * (internal) route group, and every API route enforces requireInternalAdmin.
 */
export default async function DiscoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ case_id?: string }>
}) {
  const { case_id: initialCaseId } = await searchParams
  const db = createAdminClient()
  const { data, error } = await db
    .from('cases')
    .select('id, internal_status, created_at, customers!customer_id ( first_name, last_name )')
    .eq('is_test', false)
    .in('internal_status', [...OPEN_STAGES])
    .order('created_at', { ascending: false })
    .limit(400)

  const { data: stages } = await db.from('stage_translations').select('internal_status, agency_label')
  const stageLabel = new Map((stages ?? []).map((s) => [s.internal_status as string, s.agency_label as string]))

  const options: ReferralOption[] = (data ?? []).map((c) => {
    const cust = c.customers as unknown as { first_name: string; last_name: string } | null
    return {
      value: c.id as string,
      label: cust ? `${cust.first_name} ${cust.last_name}` : 'Unknown customer',
      detail: `${stageLabel.get(c.internal_status as string) ?? c.internal_status} · ${new Date(c.created_at as string).toLocaleDateString('en-US')}`,
    }
  })

  return (
    <WorkflowPage
      heading={
        <WorkflowPageHeader
          title="Discovery"
          back={<WorkflowBackLink href="/my-work">Back to My Work</WorkflowBackLink>}
        />
      }
    >
      <DiscoveryClient
        referrals={options}
        loadError={error ? 'Could not load the referrals. Reload the page.' : null}
        initialCaseId={initialCaseId ?? null}
      />
    </WorkflowPage>
  )
}
