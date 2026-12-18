import type { Metadata } from 'next'
import { WorkflowPage, WorkflowPageHeader, WorkflowBackLink } from '@/components/workflow'
import { ScheduleAppointmentsClient } from './ScheduleAppointmentsClient'

export const metadata: Metadata = { title: 'Schedule Appointments' }
export const dynamic = 'force-dynamic'

/**
 * Schedule Appointments: call the customers who need an appointment and put it
 * on a producer's calendar. One customer at a time, with what the caller needs
 * in the middle and the customer's history on the right.
 *
 * It is not tied to one kind of work. Today the work comes from 1035 review
 * candidates; any other source of "this customer needs an appointment" feeds the
 * same screen (see src/lib/appointments/requests.ts).
 *
 * Gated to internal staff by the (internal) route group; the API routes also
 * enforce requireInternalAdmin. A My Work activity, so Back returns there.
 */
export default async function ScheduleAppointmentsPage({
  searchParams,
}: {
  // Optional deep link: ?customer_id= opens straight on that customer (e.g. from
  // the 1035 candidate screen).
  searchParams: Promise<{ customer_id?: string }>
}) {
  const { customer_id: initialCustomerId } = await searchParams
  return (
    <WorkflowPage
      heading={
        <WorkflowPageHeader
          title="Schedule Appointments"
          back={<WorkflowBackLink href="/my-work">Back to My Work</WorkflowBackLink>}
        />
      }
    >
      <ScheduleAppointmentsClient initialCustomerId={initialCustomerId ?? null} />
    </WorkflowPage>
  )
}
