'use client'

/**
 * ScheduleInfoColumn: the INFORMATION column of the Schedule Appointments
 * workbench. Only what the caller needs to make this call, in the order they
 * need it:
 *   1. Why this customer is here, and anything the producer said about them.
 *   2. The policies the appointment is about (read only, collapsed).
 *   3. Customer contact: the shared Customer Contact Card, last. The phone is
 *      already on the Call button; this is where details are confirmed or fixed.
 *
 * The first two cards are about the SOURCE of the request (today a 1035 review).
 * A new source adds its own card here; the contact card stays for all of them.
 */

import type { ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import { CustomerContactCard, PolicySummaryList } from '@/components/workflow'
import type { AppointmentRequest } from '@/lib/appointments/requests'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'

function InfoCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow">
      <div className="mb-3 flex items-center gap-2">
        <ClipboardList className="size-5 text-brand" aria-hidden />
        <h3 className="text-[22px] font-semibold leading-tight text-ink">{title}</h3>
      </div>
      {children}
    </section>
  )
}

export function ScheduleInfoColumn({
  request,
  onContactPreviewChange,
}: {
  request: AppointmentRequest
  /** The contact card's pending edit, previewed in the history column. */
  onContactPreviewChange?: (preview: NextHistoryEntryPreview | null) => void
}) {
  return (
    <>
      <InfoCard title={`Why call: ${request.purpose_label}`}>
        <p className="text-base text-ink">{request.reason}</p>
        {request.producer_note && (
          <div className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">
              Producer&apos;s note
            </p>
            <p className="whitespace-pre-line text-base text-ink">{request.producer_note}</p>
          </div>
        )}
        <p className="mt-3 text-sm text-ink-supporting">{request.project_name}</p>
      </InfoCard>
      {request.policies.length > 0 && <PolicySummaryList policies={request.policies} />}
      <CustomerContactCard customerId={request.customer_id} onPendingChange={onContactPreviewChange} />
    </>
  )
}
