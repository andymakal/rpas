'use client'
/**
 * TriageHistoryColumn: the HISTORY column of the Triage workbench, built from the
 * same shared Legos as the other call workbenches:
 *   - Tried so far: how many times we have tried this referral.
 *   - Next history entry: what recording this call will write, built live from
 *     the choice on the action panel.
 *   - Additional notes for history: anything extra, saved with the call entry.
 *   - Customer history: the customer's whole contact log, newest first.
 */
import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { CustomerHistoryCard, HistoryNotesField, NextHistoryEntry } from '@/components/workflow'
import { clockLabel } from '@/lib/calendar/callback-precision'
import type { HistoryEvent, NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import type { TriageItem } from '@/lib/triage/worklist'
import type { TriageSelection } from './TriageCallPanel'

function day(iso: string): string {
  return DateTime.fromISO(iso).toFormat('ccc, LLL d')
}

/** The entry recording this call will write, in the operator's words. History
 * records what happened with the customer, never internal workflow, and a
 * prompt to the operator is not history, so an unfinished choice shows less. */
export function describeTriageCall(
  sel: TriageSelection | null,
  item: TriageItem,
  note: string,
): NextHistoryEntryPreview | null {
  if (!sel) return null
  const first = item.first_name || item.customer_name.split(' ')[0] || 'the customer'
  let summary: string
  let description: string | undefined
  if (sel.reach === 'not-reached') {
    const touches = sel.notReachedFragments.join(' · ')
    summary = `Triage call: ${sel.badNumber ? 'bad number' : 'not reached'}.`
    description = touches ? `${touches}.` : undefined
  } else if (sel.outcome === 'advance' && sel.want === 'appointment') {
    summary = `Triage call: reached ${first}. Appointment set.`
    description =
      sel.apptDate && sel.apptClock
        ? `${day(sel.apptDate)} at ${clockLabel(sel.apptClock)}${sel.withName ? ` with ${sel.withName}` : ''}.`
        : undefined
  } else if (sel.outcome === 'advance' && sel.want === 'quote') {
    summary = `Triage call: reached ${first}. Wants a quote.`
    description = [sel.withName ? `${sel.withName} will reach out` : null, sel.reachOutBy ? `by ${day(sel.reachOutBy)}` : null]
      .filter(Boolean)
      .join(' ')
    if (description) description += '.'
  } else if (sel.outcome === 'decline') {
    summary = `Triage call: reached ${first}. Not interested.`
    description = sel.declineLabel ? `${sel.declineLabel}.` : undefined
  } else if (sel.outcome === 'defer') {
    summary = `Triage call: reached ${first}. Asked to be called back.`
    description = sel.laterDate ? `Call back on ${day(sel.laterDate)}.` : undefined
  } else if (sel.outcome === 'divert') {
    summary = `Triage call: reached ${first}. Wants to talk about something else.`
  } else {
    summary = `Triage call: reached ${first}.`
  }
  const n = note.trim()
  return { summary, description, note: n || undefined }
}

export function TriageHistoryColumn({
  item,
  selection,
  contactPreview,
  note,
  onNoteChange,
  busy,
}: {
  item: TriageItem
  selection: TriageSelection | null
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
      <section className="rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow" aria-label="Tried so far">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Tried so far</p>
        <p className="mt-1 text-base font-semibold text-ink">
          {item.attempts === 0 ? 'Not tried yet' : `${item.attempts} ${item.attempts === 1 ? 'touch' : 'touches'}`}
        </p>
        {item.last_contact_at && (
          <p className="text-sm text-ink-supporting">Last tried {DateTime.fromISO(item.last_contact_at).toFormat('LLL d')}.</p>
        )}
      </section>
      <NextHistoryEntry preview={contactPreview ?? describeTriageCall(selection, item, note)} />
      {selection && (
        <HistoryNotesField
          value={note}
          onChange={onNoteChange}
          disabled={busy}
          idPrefix="triage-note"
          placeholder="For example: prefers mornings. Wife will join the call."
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