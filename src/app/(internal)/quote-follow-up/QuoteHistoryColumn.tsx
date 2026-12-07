'use client'
/**
 * QuoteHistoryColumn: the HISTORY column of the Quote Follow-Up workbench, built
 * from the same shared Legos as the call workbench:
 *   - Next history entry: what recording this call will write, built live from
 *     the choice on the action panel.
 *   - Additional notes for history: anything extra to save with that entry, e.g.
 *     "Re-quoted 250k, 500k and 1M at 10 and 20 years." Saved as part of the
 *     dated call entry, so it shows in history.
 *   - Customer history: the customer's whole contact log (servicing work and
 *     every referral and quote touch), newest first.
 */
import { useEffect, useState } from 'react'
import { CustomerHistoryCard, HistoryNotesField, NextHistoryEntry } from '@/components/workflow'
import type { HistoryEvent, NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import type { QuoteItem } from '@/lib/quote-follow-up/worklist'
import type { QuoteCallSelection } from './QuoteFollowUpPanel'
import { clockLabel, shortDate } from './format'

/** The entry recording this call will write, in the operator's words. */
export function describeQuoteCall(
  sel: QuoteCallSelection | null,
  item: QuoteItem,
  note: string,
): NextHistoryEntryPreview | null {
  if (!sel) return null
  const first = item.customer_name.split(' ')[0] || 'the customer'
  let summary: string
  let description: string | undefined
  if (sel.reach === 'not-reached') {
    summary = 'Quote follow-up call: not reached.'
    description = item.has_lsp
      ? 'The quote moves to Quote: Following Up, next follow-up in 3 days. If you send it back to the LSP instead, the entry says so.'
      : 'The quote moves to Quote: Following Up, next follow-up in 3 days.'
  } else if (!sel.outcome) {
    summary = `Quote follow-up call: reached ${first}.`
    description = 'Pick what they decided.'
  } else if (sel.outcome === 'interested') {
    summary = `Quote follow-up call: reached ${first}. Still interested.`
    description = sel.followUp ? `Next follow-up ${shortDate(sel.followUp)}.` : undefined
  } else if (sel.outcome === 'not_interested') {
    summary = `Quote follow-up call: reached ${first}. Not interested.`
    description = 'The quote moves to Client not interested.'
  } else if (sel.start === 'now') {
    summary = `Quote follow-up call: reached ${first}. Ready to move forward, starting now.`
    description = 'The quote moves to Working on application completion.'
  } else if (sel.start === 'appointment') {
    summary = `Quote follow-up call: reached ${first}. Ready to move forward, appointment set.`
    const when = sel.apptDate
      ? `${shortDate(sel.apptDate)}${sel.apptClock ? ` at ${clockLabel(sel.apptClock)}` : ''}`
      : null
    description = when ? `Appointment ${when}${sel.apptWithName ? ` with ${sel.apptWithName}` : ''}.` : undefined
  } else {
    summary = `Quote follow-up call: reached ${first}. Ready to move forward.`
    description = 'Pick starting now or an appointment.'
  }
  const n = note.trim()
  return { summary, description, note: n || undefined }
}

export function QuoteHistoryColumn({
  item,
  selection,
  contactPreview,
  note,
  onNoteChange,
  busy,
}: {
  item: QuoteItem
  selection: QuoteCallSelection | null
  /** A pending contact-card edit; its preview wins while the card is open. */
  contactPreview: NextHistoryEntryPreview | null
  note: string
  onNoteChange: (next: string) => void
  busy: boolean
}) {
  const [events, setEvents] = useState<HistoryEvent[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setEvents([])
    setError(null)
    void (async () => {
      try {
        const res = await fetch(`/api/customers/${item.customer_id}/contact-history`, { cache: 'no-store' })
        const json = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok) {
          setError(json?.error ?? 'Could not load the customer history.')
          return
        }
        setEvents((json?.data?.customer_history ?? []) as HistoryEvent[])
      } catch {
        if (!cancelled) setError('Could not reach the server to load the customer history.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [item.customer_id])

  return (
    <>
      {/* How contact has gone so far, read from the history below. */}
      <section className="rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow" aria-label="Contact so far">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Contact so far</p>
        <p className="mt-1 text-base font-semibold text-ink">{item.contact_label}</p>
        <p className="text-sm text-ink-supporting">{item.contact_basis}</p>
      </section>
      <NextHistoryEntry preview={contactPreview ?? describeQuoteCall(selection, item, note)} />
      {selection && (
        <HistoryNotesField
          value={note}
          onChange={onNoteChange}
          disabled={busy}
          idPrefix="qfu-note"
          placeholder="For example: re-quoted 250k, 500k and 1M at 10 and 20 years. Left a voicemail."
        />
      )}
      {error ? (
        <p className="text-sm text-status-missing-strong">{error}</p>
      ) : (
        <CustomerHistoryCard events={events} />
      )}
    </>
  )
}
