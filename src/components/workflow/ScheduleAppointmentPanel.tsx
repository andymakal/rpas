'use client'

/**
 * ScheduleAppointmentPanel: the ACTION panel for the call that sets an
 * appointment. It is not specific to any one kind of work. The same panel
 * serves a 1035 review candidate, a referral the agency called ("would you like
 * to talk to a producer?"), or any customer someone needs to put on a
 * producer's calendar.
 *
 * The call has one shape: dial, did you reach them, and if so what did they
 * decide.
 *
 *   Reached     -> Set the appointment (who, date, time, length), Call back
 *                  later (pick a date), or They don't want one.
 *   Didn't reach -> Record it. The host decides when to try again.
 *
 * The panel books the appointment itself (calendar spine, with the
 * double-booking guard) so a conflict shows right here, then tells the host
 * what happened. The host owns what that means for its own workflow (history,
 * next state) and passes the words (heading, reason, what declining means).
 * Controlled by the host for note text and busy state, like the other call
 * panels. Built from the shared Legos.
 */

import { useEffect, useState } from 'react'
import { CalendarPlus, CircleCheck, CircleX, PhoneForwarded, ThumbsDown } from 'lucide-react'
import { ActionPanel, ContextLabel, WorkflowButton } from './primitives'
import { BinaryChoice } from './BinaryChoice'
import { CallButton } from './CallButton'
import { CallContextCard } from './CallContextCard'
import { CallMentorCap } from './CallMentorCap'
import { DoneSkipActions } from './DoneSkipActions'
import { AppointmentFields, useAppointmentDraft, type AppointmentWith } from './AppointmentFields'
import { bookAppointment } from '@/lib/calendar/book-appointment'
import { cn } from '@/lib/utils'

export type ScheduleOutcome = 'booked' | 'later' | 'declined'

/** The live choice, reported up so the host can preview the history entry. */
export interface ScheduleSelection {
  reach: 'reached' | 'not-reached'
  outcome: ScheduleOutcome | null
  apptDate: string | null
  apptClock: string | null
  apptWithName: string | null
  laterDate: string | null
}

/** What was booked, handed to the host after the calendar accepts it. */
export interface BookedAppointment {
  appointmentId: string
  date: string
  clock: string
  withId: string
  withName: string
  durationMinutes: number
}

const fieldCls =
  'mt-0.5 block rounded-lg border border-surface-border-strong px-2.5 py-1.5 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash'

function todayPlus(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function ScheduleAppointmentPanel({
  customerId,
  heading,
  explanation,
  contextLabel,
  reason,
  phone,
  team,
  defaultWithId,
  myProducerId,
  customerZoneLabel,
  source,
  appointmentTitle,
  declineLabel = "They don't want one",
  declineHelp,
  notReachedHelp,
  busy,
  errorText,
  note,
  onSelectionChange,
  onBooked,
  onCallLater,
  onNotReached,
  onDeclined,
  onSkip,
}: {
  customerId: string
  /** "Schedule your review with Jane Smith". */
  heading: string
  /** The mentor line: what this call is and how to handle it. */
  explanation: string
  /** The tag, e.g. "Schedule 1035 review". */
  contextLabel: string
  /** Why this customer is here, one plain line. */
  reason?: string | null
  phone: string | null
  /** Who the appointment can be with. */
  team: AppointmentWith[]
  defaultWithId: string
  myProducerId: string
  customerZoneLabel?: string | null
  /** The workflow that asked for the appointment (a reference, not an owner). */
  source: { type: string; id: string }
  /** The calendar entry's title, e.g. "1035 review: Jane Smith". */
  appointmentTitle: string
  /** The label and consequence of "they don't want one". The host decides what
   * it means (the system never closes anything on its own). */
  declineLabel?: string
  declineHelp?: string
  /** What recording "didn't reach" does, e.g. "We will try again in 3 days." */
  notReachedHelp?: string
  busy: boolean
  errorText: string | null
  /** The history note (edited in the history column), saved with the call. */
  note: string
  onSelectionChange: (selection: ScheduleSelection | null) => void
  /** The calendar accepted the appointment. The host records the rest. */
  onBooked: (booked: BookedAppointment, note: string) => void
  onCallLater: (date: string, note: string) => void
  onNotReached: (note: string) => void
  onDeclined: (note: string) => void
  onSkip: () => void
}) {
  const [reach, setReach] = useState<'reached' | 'not-reached' | null>(null)
  const [outcome, setOutcome] = useState<ScheduleOutcome | null>(null)
  const [laterDate, setLaterDate] = useState(() => todayPlus(7))
  const [booking, setBooking] = useState(false)
  const [bookError, setBookError] = useState<string | null>(null)
  const appt = useAppointmentDraft(defaultWithId)

  useEffect(() => {
    if (!reach) {
      onSelectionChange(null)
      return
    }
    onSelectionChange({
      reach,
      outcome: reach === 'reached' ? outcome : null,
      apptDate: appt.draft.date || null,
      apptClock: appt.draft.clock || null,
      apptWithName: team.find((m) => m.id === appt.draft.withId)?.name ?? null,
      laterDate: outcome === 'later' ? laterDate : null,
    })
  }, [reach, outcome, appt.draft, laterDate, team, onSelectionChange])

  const working = busy || booking
  const reachedReady =
    outcome === 'booked' ? appt.ready : outcome === 'later' ? laterDate >= todayPlus(0) : outcome === 'declined'

  async function recordReached() {
    if (!outcome) return
    const trimmed = note.trim()
    if (outcome === 'later') return onCallLater(laterDate, trimmed)
    if (outcome === 'declined') return onDeclined(trimmed)
    setBooking(true)
    setBookError(null)
    const withName = team.find((m) => m.id === appt.draft.withId)?.name ?? 'the producer'
    const result = await bookAppointment({
      customerId,
      date: appt.draft.date,
      clock: appt.draft.clock,
      producerId: appt.draft.withId,
      durationMinutes: appt.draft.durationMinutes,
      sourceType: source.type,
      sourceId: source.id,
      title: appointmentTitle,
      location: phone ?? undefined,
      notes: trimmed || undefined,
    })
    setBooking(false)
    if (!result.ok) {
      setBookError(result.error)
      return
    }
    onBooked(
      {
        appointmentId: result.appointmentId,
        date: appt.draft.date,
        clock: appt.draft.clock,
        withId: appt.draft.withId,
        withName,
        durationMinutes: appt.draft.durationMinutes,
      },
      trimmed,
    )
  }

  const shownError = bookError ?? errorText

  return (
    <ActionPanel>
      <div className="space-y-3">
        <CallMentorCap heading={heading}>{explanation}</CallMentorCap>
        <CallContextCard label={contextLabel} reason={reason} />
      </div>

      <CallButton phone={phone} />

      <BinaryChoice
        question="Did you reach them?"
        options={[
          { value: 'reached', label: 'Reached', icon: CircleCheck },
          { value: 'not-reached', label: "Didn't reach", icon: CircleX },
        ]}
        value={reach}
        onChange={(v) => {
          setReach(v)
          setOutcome(null)
          setBookError(null)
        }}
        disabled={working}
      />

      {reach === 'reached' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <ContextLabel>What did they decide?</ContextLabel>
            <div className="grid gap-2 sm:grid-cols-3">
              <WorkflowButton
                icon={CalendarPlus}
                selected={outcome === 'booked'}
                disabled={working}
                className="w-full justify-center"
                onClick={() => setOutcome(outcome === 'booked' ? null : 'booked')}
              >
                Set the appointment
              </WorkflowButton>
              <WorkflowButton
                icon={PhoneForwarded}
                selected={outcome === 'later'}
                disabled={working}
                className="w-full justify-center"
                onClick={() => setOutcome(outcome === 'later' ? null : 'later')}
              >
                Call back later
              </WorkflowButton>
              <WorkflowButton
                icon={ThumbsDown}
                selected={outcome === 'declined'}
                disabled={working}
                className="w-full justify-center"
                onClick={() => setOutcome(outcome === 'declined' ? null : 'declined')}
              >
                {declineLabel}
              </WorkflowButton>
            </div>
            {outcome === 'declined' && declineHelp && (
              <p className="text-sm text-ink-secondary">{declineHelp}</p>
            )}
          </div>

          {outcome === 'booked' && (
            <AppointmentFields
              api={appt}
              team={team}
              myProducerId={myProducerId}
              customerZoneLabel={customerZoneLabel}
              busy={working}
              idPrefix="sched"
            />
          )}

          {outcome === 'later' && (
            <div>
              <label htmlFor="sched-later" className="block text-xs font-medium text-ink-secondary">
                Call back on
              </label>
              <input
                id="sched-later"
                type="date"
                value={laterDate}
                min={todayPlus(0)}
                disabled={working}
                onChange={(e) => setLaterDate(e.target.value)}
                className={cn(fieldCls)}
              />
              <p className="mt-1 text-sm text-ink-secondary">
                They leave your list until that day, then come back.
              </p>
            </div>
          )}

          <DoneSkipActions
            canComplete={reachedReady}
            busy={working}
            doneLabel={outcome === 'booked' ? 'Book it' : 'Record call'}
            onDone={() => void recordReached()}
            onSkip={onSkip}
          />
        </div>
      )}

      {reach === 'not-reached' && (
        <div className="space-y-2">
          {notReachedHelp && <p className="text-sm text-ink-secondary">{notReachedHelp}</p>}
          <DoneSkipActions
            canComplete
            busy={working}
            doneLabel="Record not reached"
            onDone={() => onNotReached(note.trim())}
            onSkip={onSkip}
          />
        </div>
      )}

      {reach === null && (
        <DoneSkipActions canComplete={false} busy={working} onDone={() => {}} onSkip={onSkip} />
      )}

      {shownError && <p className="text-sm text-status-missing-strong">{shownError}</p>}
    </ActionPanel>
  )
}
