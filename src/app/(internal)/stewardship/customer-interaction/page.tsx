import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { WorkflowPage } from '@/components/workflow'
import { resolveScreenVersion, versionSwitchingEnabled } from '@/lib/screen-versions'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { CustomerInteractionClient } from './CustomerInteractionClient'
import { CustomerInteractionHeading } from './CustomerInteractionHeading'

export const metadata: Metadata = { title: 'Customer Interaction' }
export const dynamic = 'force-dynamic'

/**
 * Customer Interaction — the direct working surface for the step between routine
 * calling/outreach and Servicing Access. Clicking the activity in My Work lands
 * straight on the first customer who has genuinely engaged (responded by email,
 * phone, or text, or been reached on a call) but has NOT yet returned the signed
 * authorization, and a customer search lets an employee open a specific customer
 * the moment a response comes in.
 *
 * The business behavior is the EXISTING stewardship task driven into its guided
 * conversation flow (record incoming responses, outgoing replies, conversation
 * notes, and follow-up commitments), so every rule is reused unchanged. When the
 * signed authorization arrives the customer moves on to the existing Servicing
 * Access workflow automatically; an incomplete form keeps them here until it is
 * resolved. An explicit refusal stops outreach (reversible via reopen).
 *
 * The whole (internal) route group is gated to internal staff; the stewardship
 * API routes additionally enforce requireInternalAdmin and the capability/claim
 * gate, so the opened population equals exactly what My Work counted.
 */
export default async function CustomerInteractionPage({
  searchParams,
}: {
  searchParams: Promise<{ project_id?: string; v?: string }>
}) {
  const { project_id: projectId, v } = await searchParams
  const version = resolveScreenVersion(v)
  const supabase = createAdminClient()

  // Optional project scope: when present, scope the session to that project's
  // customer-interaction population exactly as the board population view does.
  let project: { id: string; name: string } | null = null
  if (projectId) {
    const { data } = await supabase
      .from('projects')
      .select('id, name')
      .eq('id', projectId)
      .maybeSingle()
    if (data) project = { id: data.id as string, name: data.name as string }
  }

  const actorTimeZone = await getActorTimeZone()

  return (
    <WorkflowPage
      heading={<CustomerInteractionHeading version={version} showToggle={versionSwitchingEnabled()} projectId={projectId} />}
    >
      <CustomerInteractionClient
        projectId={project?.id ?? null}
        actorTimeZone={actorTimeZone}
        version={version}
      />
    </WorkflowPage>
  )
}
