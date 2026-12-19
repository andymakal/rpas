'use client'

/**
 * ScheduleHistoryColumn: the HISTORY column of the Schedule Appointments
 * workbench, built from the same shared Legos as the other call workbenches:
 *   - Tried so far: how many times we have tried to set this appointment.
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
import type { AppointmentRequest } from '@/lib/appointments/requests'
import type { ScheduleSelection } from '@/components/workflow'

function day(iso: string): string {
  return DateTime.fromISO(iso).toFormat('ccc, LLL d')
}

/** The entry recording this call will write, in the operator's words. */
export function describeScheduleCall(
  sel: ScheduleSelection | null,
  request: AppointmentRequest,
  note: string,
): NextHistoryEntryPreview | null {
  if (!sel) return null
  const first = request.customer_name.split(' ')[0] || 'the customer'
  let summary: string
  let description: string | undefined
  if (sel.reach === 'not-reached') {
    // The touches read exactly as the channel Legos phrase them
    // ("Voicemail · Texted · Emailed"), so the preview matches what is recorded.
    const touches = sel.notReachedFragments.join(' · ')
    summary = `${request.purpose_label} scheduling call: ${sel.badNumber ? 'bad number' : 'not reached'}.`
    description = [touches ? `${touches}.` : null, 'They come back to the list in 3 days.'].filter(Boolean).join(' ')
  } else if (!sel.outcome) {
    summary = `${request.purpose_label} scheduling call: reached ${first}.`
    description = 'Pick what they decided.'
  } else if (sel.outcome === 'booked') {
    summary = `${request.purpose_label} scheduling call: reached ${first}. Appointment set.`
    description =
      sel.apptDate && sel.apptClock
        ? `${day(sel.apptDate)} at ${clockLabel(sel.apptClock)}${sel.apptWithName ? ` with ${sel.apptWithName}` : ''}. It goes on their calendar.`
        : 'Pick the date and time.'
  } else if (sel.outcome === 'later') {
    summary = `${request.purpose_label} scheduling call: reached ${first}. Asked to be called back.`
    description = sel.laterDate ? `They come back to the list on ${day(sel.laterDate)}.` : undefined
  } else {
    summary = `${request.purpose_label} scheduling call: reached ${first}. Does not want a ${request.purpose_label}.`
    description = 'They leave the list and the decision goes back to the producer.'
  }
  const n = note.trim()
  return { summary, description, note: n || undefined }
}

export function ScheduleHistoryColumn({
  request,
  selection,
  contactPreview,
  note,
  onNoteChange,
  busy,
}: {
  request: AppointmentRequest
  selection: ScheduleSelection | null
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
        const res = await fetch(`/api/customers/${request.customer_id}/contact-history`, { cache: 'no-store' })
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
  }, [request.customer_id])

  return (
    <>
      <section className="rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow" aria-label="Tried so far">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Tried so far</p>
        <p className="mt-1 text-base font-semibold text-ink">
          {request.attempts === 0
            ? 'Not tried yet'
            : `${request.attempts} ${request.attempts === 1 ? 'attempt' : 'attempts'}`}
        </p>
        {request.last_attempt_at && (
          <p className="text-sm text-ink-supporting">
            Last tried {DateTime.fromISO(request.last_attempt_at).toFormat('LLL d')}.
          </p>
        )}
      </section>
      <NextHistoryEntry preview={contactPreview ?? describeScheduleCall(selection, request, note)} />
      {selection && (
        <HistoryNotesField
          value={note}
          onChange={onNoteChange}
          disabled={busy}
          idPrefix="sched-note"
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
