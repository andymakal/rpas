import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink, VersionToggle } from '@/components/workflow'
import { resolveScreenVersion, versionSwitchingEnabled } from '@/lib/screen-versions'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { ServicingAccessClient } from '../servicing-access/ServicingAccessClient'

export const metadata: Metadata = { title: 'Confirm with the Carrier' }
export const dynamic = 'force-dynamic'

/**
 * Confirm with the Carrier: the signed authorization has gone to the carrier;
 * check whether the carrier shows us as servicing agent, policy by policy, or
 * record a follow-up or a correction. The last confirmation opens the
 * customer's determination. Shares its client with Receive Signed Forms
 * (/stewardship/servicing-access), filtered to customers waiting on the carrier.
 *
 * The business behavior is the EXISTING stewardship task driven into its
 * servicing-access flow (save the signed form, prepare the carrier email, send +
 * confirm, seven-day carrier follow-up, per-policy carrier confirmation), so
 * every business rule is reused unchanged. Confirming servicing access opens the
 * customer in determination automatically via the existing handoff.
 *
 * The whole (internal) route group is gated to internal staff; the stewardship
 * API routes additionally enforce requireInternalAdmin and the capability/claim
 * gate, so the opened population equals exactly what My Work counted.
 */
export default async function ConfirmWithCarrierPage({
  searchParams,
}: {
  searchParams: Promise<{ project_id?: string; item_id?: string; v?: string }>
}) {
  const { project_id: projectId, item_id: initialItemId, v } = await searchParams
  const version = resolveScreenVersion(v)
  const supabase = createAdminClient()

  // Optional project scope: when present, scope the session to that project's
  // servicing-access population exactly as the board population view does.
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
      heading={
        <WorkflowPageHeader
          title="Confirm with the Carrier"
          back={<WorkflowBackLink href="/my-work">Back to My Work</WorkflowBackLink>}
          actions={versionSwitchingEnabled()
            ? <VersionToggle current={version} keep={{ project_id: projectId }} />
            : undefined}
        />
      }
    >
      <ServicingAccessClient
        projectId={project?.id ?? null}
        initialItemId={initialItemId ?? null}
        actorTimeZone={actorTimeZone}
        version={version}
        stage="carrier"
      />
    </WorkflowPage>
  )
}
