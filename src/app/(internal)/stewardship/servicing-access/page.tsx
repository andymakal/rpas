import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink, VersionToggle } from '@/components/workflow'
import { resolveScreenVersion, versionSwitchingEnabled } from '@/lib/screen-versions'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { ServicingAccessClient } from './ServicingAccessClient'

export const metadata: Metadata = { title: 'Servicing Access' }
export const dynamic = 'force-dynamic'

/**
 * Servicing Access — the direct working surface for the stage between Outreach
 * and Determination. Clicking the activity in My Work lands straight on
 * the first eligible customer whose signed servicing-agent authorization is in
 * hand (no intermediate customer-list screen), and a customer search lets an
 * employee open a specific customer the moment a signed authorization arrives.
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
export default async function ServicingAccessPage({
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
          title="Servicing Access"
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
      />
    </WorkflowPage>
  )
}
