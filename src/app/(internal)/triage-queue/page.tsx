import type { Metadata } from 'next'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink } from '@/components/workflow'
import { TriageQueueClient } from './TriageQueueClient'

export const metadata: Metadata = { title: 'Triage' }
export const dynamic = 'force-dynamic'

/**
 * Triage: call the referrals that just arrived and are waiting to be routed.
 * One referral at a time: what the referral says and the light discovery in the
 * middle, the customer's history on the right. Reached resolves to an
 * appointment, a quote request to a producer, a call-back date, not interested,
 * or an existing-customer service need. Not reached logs the attempt with the
 * voicemail, text and email touches.
 *
 * The older dark /triage stays as the fallback. Gated to internal staff by the
 * (internal) route group; the API routes also enforce requireInternalAdmin. A
 * My Work activity, so Back returns there.
 */
export default async function TriageQueuePage({
  searchParams,
}: {
  // Optional deep link: ?case_id= opens straight on that referral.
  searchParams: Promise<{ case_id?: string }>
}) {
  const { case_id: initialCaseId } = await searchParams
  return (
    <WorkflowPage
      heading={
        <WorkflowPageHeader
          title="Triage"
          back={<WorkflowBackLink href="/my-work">Back to My Work</WorkflowBackLink>}
        />
      }
    >
      <TriageQueueClient initialCaseId={initialCaseId ?? null} />
    </WorkflowPage>
  )
}