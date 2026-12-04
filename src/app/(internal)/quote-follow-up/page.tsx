import type { Metadata } from 'next'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink } from '@/components/workflow'
import { QuoteFollowUpClient } from './QuoteFollowUpClient'

export const metadata: Metadata = { title: 'Quote Follow-Up' }
export const dynamic = 'force-dynamic'

/**
 * Quote Follow-Up: call the customers who were given a quote and have not
 * decided. One quote at a time, with the contact and quote details, then
 * reached / not reached. Reached records the outcome; not reached logs the
 * attempt and lets the operator choose to send the quote back to the LSP.
 *
 * Gated to internal staff by the (internal) route group; the API routes also
 * enforce requireInternalAdmin. A My Work activity, so Back returns there.
 */
export default function QuoteFollowUpPage() {
  return (
    <WorkflowPage
      heading={
        <WorkflowPageHeader
          title="Quote Follow-Up"
          back={<WorkflowBackLink href="/my-work">Back to My Work</WorkflowBackLink>}
        />
      }
    >
      <QuoteFollowUpClient />
    </WorkflowPage>
  )
}
