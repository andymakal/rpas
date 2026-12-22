'use client'
/**
 * TriageInfoColumn: the INFORMATION column of the Triage workbench. What the
 * caller needs to take the call, in the order they need it:
 *   1. What the referral says and who sent it.
 *   2. The discovery (who it is for, what they want, health), taken as the call goes.
 *   3. Customer contact: the shared Customer Contact Card, last. The phone is
 *      already on the Call button; this is where details are confirmed or fixed.
 */
import type { ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import { CustomerContactCard } from '@/components/workflow'
import type { TriageItem } from '@/lib/triage/worklist'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import { TriageDiscovery } from './TriageDiscovery'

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

export function TriageInfoColumn({
  item,
  onContactPreviewChange,
}: {
  item: TriageItem
  /** The contact card's pending edit, previewed in the history column. */
  onContactPreviewChange?: (preview: NextHistoryEntryPreview | null) => void
}) {
  const from = [item.lsp_name, item.agency_name].filter(Boolean).join(' · ')
  return (
    <>
      <InfoCard title="The referral">
        {from && <p className="text-base font-semibold text-ink">{from}</p>}
        <p className="text-base text-ink-secondary">
          {item.days_waiting === 0 ? 'Arrived today' : `Waiting ${item.days_waiting} ${item.days_waiting === 1 ? 'day' : 'days'}`}
          {item.is_hot ? ' · Hot lead' : ''}
        </p>
        {item.referral_notes && (
          <p className="mt-2 whitespace-pre-line text-base text-ink">{item.referral_notes}</p>
        )}
      </InfoCard>
      <TriageDiscovery key={item.case_id} caseId={item.case_id} />
      <CustomerContactCard customerId={item.customer_id} onPendingChange={onContactPreviewChange} />
    </>
  )
}