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
 *   Didn't reach -> The same three follow-up touches as every outreach call:
 *                  voicemail, text and email (the shared channel Legos), each
 *                  answered Yes or No-with-a-reason, plus a bad-number check that
 *                  grays the phone touches. Record is grayed until every touch
 *                  that can be used is answered. The host decides when to try
 *                  again.
 *
 * The panel books the appointment itself (calendar spine, with the
 * double-booking guard) so a conflict shows right here, then tells the host
 * what happened. The host owns what that means for its own workflow (history,
 * next state) and passes the words (heading, reason, what declining means).
 * Controlled by the host for note text and busy state, like the other call
 * panels. Built from the shared Legos.
 */

import { useEffect, useState } from 'react'
import { CalendarPlus, CircleCheck, CircleX, PhoneForwarded, PhoneOff, ThumbsDown } from 'lucide-react'
import { ActionPanel, ContextLabel, WorkflowButton } from './primitives'
import { BinaryChoice } from './BinaryChoice'
import { CallButton } from './CallButton'
import { CallContextCard } from './CallContextCard'
import { CallMentorCap } from './CallMentorCap'
import { DoneSkipActions } from './DoneSkipActions'
import { VoicemailAttempt, useVoicemailDraft, voicemailOutcome } from './VoicemailAttempt'
import { TextAttempt, useTextDraft, textOutcome } from './TextAttempt'
import { EmailAttempt, useFollowUpEmailDraft, emailOutcome } from './EmailAttempt'
import { AppointmentFields, useAppointmentDraft, type AppointmentWith } from './AppointmentFields'
import { CallGuide, type CallGuideContent } from './CallGuide'
import { bookAppointment } from '@/lib/calendar/book-appointment'
import type { PreparedEmail } from '@/lib/email/prepared-email'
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
  /** Didn't reach: the number is marked bad. */
  badNumber: boolean
  /** Didn't reach: what each follow-up touch will say in history. */
  notReachedFragments: string[]
}

/** The follow-up touches for a call that does not connect, supplied by the host
 * (its own scripts and the customer's contact facts). */
export interface FollowUpTouches {
  voicemailScript: string
  /** A voicemail names the office callback number, so it needs one. */
  canVoicemail: boolean
  textScript: string
  canText: boolean
  /** The customer opted out of texting (changes the grayed wording). */
  textOptedOut: boolean
  /** The prepared follow-up email, with the customer's standard copies. */
  email: PreparedEmail
  canEmail: boolean
}

/** What a didn't-reach attempt recorded: which touches were completed. */
export interface NotReachedAttempt {
  voicemail: boolean
  text: boolean
  email: boolean
  badNumber: boolean
  /** The history note, with any typed No reasons folded in. */
  note: string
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

/** The three things a reached customer can decide, one per row. */
const OUTCOMES: { value: ScheduleOutcome; label: string; icon: typeof CalendarPlus }[] = [
  { value: 'booked', label: 'Set the appointment', icon: CalendarPlus },
  { value: 'later', label: 'Call back later', icon: PhoneForwarded },
  { value: 'declined', label: "Doesn't want an appointment", icon: ThumbsDown },
]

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
  declineLabel = "Doesn't want an appointment",
  followUp,
  callGuide,
  defaultDurationMinutes,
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
  /** '' leaves the choice to the scheduler. */
  defaultWithId: string
  /** The appointment length to start from, in minutes. */
  defaultDurationMinutes?: number
  myProducerId: string
  customerZoneLabel?: string | null
  /** The workflow that asked for the appointment (a reference, not an owner). */
  source: { type: string; id: string }
  /** The calendar entry's title, e.g. "1035 review: Jane Smith". */
  appointmentTitle: string
  /** The voicemail, text and email for a call that does not connect. */
  followUp: FollowUpTouches
  /** What to say once the customer picks up (talking points, script, common
   * responses), in this screen's own words. Omit for none. */
  callGuide?: CallGuideContent
  /** The label for "they don't want it", in the host's words, e.g.
   * "Doesn't want a review". What it means is the host's (the system never
   * closes anything on its own). */
  declineLabel?: string
  busy: boolean
  errorText: string | null
  /** The history note (edited in the history column), saved with the call. */
  note: string
  onSelectionChange: (selection: ScheduleSelection | null) => void
  /** The calendar accepted the appointment. The host records the rest. */
  onBooked: (booked: BookedAppointment, note: string) => void
  onCallLater: (date: string, note: string) => void
  onNotReached: (attempt: NotReachedAttempt) => void
  onDeclined: (note: string) => void
  onSkip: () => void
}) {
  const [reach, setReach] = useState<'reached' | 'not-reached' | null>(null)
  const [outcome, setOutcome] = useState<ScheduleOutcome | null>(null)
  const [laterDate, setLaterDate] = useState(() => todayPlus(7))
  const [booking, setBooking] = useState(false)
  const [bookError, setBookError] = useState<string | null>(null)
  const appt = useAppointmentDraft(defaultWithId, defaultDurationMinutes)
  // Didn't reach: the three follow-up touches and the bad-number check.
  const voicemailDraft = useVoicemailDraft()
  const textDraft = useTextDraft()
  const emailDraft = useFollowUpEmailDraft()
  const [badNumber, setBadNumber] = useState(false)
  const canVoicemail = followUp.canVoicemail && !badNumber
  const canText = followUp.canText && !badNumber
  const vmOut = voicemailOutcome(voicemailDraft, canVoicemail)
  const textOut = textOutcome(textDraft, canText, followUp.textOptedOut ? 'opted-out' : 'not-textable')
  const emailOut = emailOutcome(emailDraft, followUp.canEmail)
  const touchesComplete = vmOut.complete && textOut.complete && emailOut.complete
  function resetNotReached() {
    voicemailDraft.reset()
    textDraft.reset()
    emailDraft.reset()
    setBadNumber(false)
  }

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
      badNumber: reach === 'not-reached' && badNumber,
      notReachedFragments:
        reach === 'not-reached' ? [vmOut.fragment, textOut.fragment, emailOut.fragment].filter(Boolean) : [],
    })
  }, [reach, outcome, appt.draft, laterDate, team, onSelectionChange, badNumber, vmOut.fragment, textOut.fragment, emailOut.fragment])

  function recordNotReached() {
    const parts = [note.trim(), vmOut.note, textOut.note, emailOut.note].filter(Boolean)
    onNotReached({
      voicemail: vmOut.touch,
      text: textOut.touch,
      email: emailOut.touch,
      badNumber,
      note: parts.join(' \u00b7 '),
    })
  }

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
          resetNotReached()
        }}
        disabled={working}
      />

      {reach === 'reached' && (
        <div className="space-y-4">
          {callGuide && <CallGuide content={callGuide} />}
          <div className="space-y-2">
            <ContextLabel>What did they decide?</ContextLabel>
            <div className="grid gap-2">
              {OUTCOMES.map((o) => (
                <WorkflowButton
                  key={o.value}
                  icon={o.icon}
                  selected={outcome === o.value}
                  disabled={working}
                  className="w-full justify-start"
                  onClick={() => setOutcome(outcome === o.value ? null : o.value)}
                >
                  {o.value === 'declined' ? declineLabel : o.label}
                </WorkflowButton>
              ))}
            </div>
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
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink-secondary">Is this a working number?</span>
            <WorkflowButton selected={!badNumber} disabled={working} onClick={() => setBadNumber(false)}>
              Yes
            </WorkflowButton>
            <WorkflowButton icon={PhoneOff} selected={badNumber} disabled={working} onClick={() => setBadNumber(true)}>
              Bad number
            </WorkflowButton>
          </div>
          <VoicemailAttempt
            draft={voicemailDraft}
            scriptLabel="Voicemail script"
            scriptBody={followUp.voicemailScript}
            available={canVoicemail}
            unavailableBody={
              badNumber
                ? 'This number is marked bad, so a voicemail can’t be left. The email below is still available.'
                : 'No office callback number is set, so the voicemail can’t name a number to call back.'
            }
            disabled={working}
          />
          <TextAttempt
            draft={textDraft}
            scriptLabel="Hearsay text"
            scriptBody={followUp.textScript}
            available={canText}
            unavailableBody={
              badNumber
                ? 'This number is marked bad, so a text can’t be sent. The email below is still available.'
                : followUp.textOptedOut
                  ? 'The customer opted out of texting.'
                  : 'No number on file that can take a text.'
            }
            disabled={working}
          />
          <EmailAttempt
            draft={emailDraft}
            email={followUp.email}
            available={followUp.canEmail}
            unavailableBody="No usable email on file, so a follow-up email can’t be sent."
            disabled={working}
          />
          <DoneSkipActions
            canComplete={touchesComplete}
            busy={working}
            doneLabel="Record this attempt"
            onDone={recordNotReached}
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
