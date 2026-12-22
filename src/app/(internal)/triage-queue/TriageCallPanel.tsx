'use client'
/**
 * TriageCallPanel: the ACTION column of the Triage workbench.
 *
 * The call has one shape: dial, did you reach them, and if so what did they
 * decide. A reached call resolves to exactly one of Bob's four outcomes:
 *
 *   yes          set an appointment with a producer, or hand a producer a quote
 *                request (a request like an appointment, with no fixed time; a
 *                quote is never sent from Triage)
 *   no           not interested, with the reason
 *   later        call back on a real date
 *   something else  an existing customer with a service need
 *
 * Didn't reach carries the same three follow-up touches as every outreach call
 * (voicemail, text, email, each answered Yes or No with a reason, plus a
 * bad-number check) and, as a separate human decision, sending the referral back
 * to the referring LSP.
 *
 * The panel books the appointment itself (calendar spine, with the double-booking
 * guard) so a conflict shows right here, then tells the host what happened. The
 * host records what the call meant for the referral. Built from the shared Legos.
 */
import { useEffect, useState } from 'react'
import { CircleCheck, CircleX, PhoneOff, Undo2 } from 'lucide-react'
import {
  ActionPanel,
  AppointmentFields,
  BinaryChoice,
  CallButton,
  CallContextCard,
  CallMentorCap,
  CallOutcomeChoice,
  ContextLabel,
  DoneSkipActions,
  EmailAttempt,
  OptionChoice,
  TextAttempt,
  VoicemailAttempt,
  WorkflowButton,
  emailOutcome,
  textOutcome,
  useAppointmentDraft,
  useFollowUpEmailDraft,
  useTextDraft,
  useVoicemailDraft,
  voicemailOutcome,
  type CallOutcomeChoiceValue,
  type FollowUpTouches,
} from '@/components/workflow'
import { bookAppointment } from '@/lib/calendar/book-appointment'
import { formatPhoneDisplay } from '@/lib/contact-input'
import type { TriageItem, TriageTeamMember } from '@/lib/triage/worklist'
import { cn } from '@/lib/utils'

export type TriageWant = 'appointment' | 'quote'

/** The live choice on the panel, reported up for the history preview. */
export interface TriageSelection {
  reach: 'reached' | 'not-reached'
  outcome: CallOutcomeChoiceValue | null
  want: TriageWant | null
  apptDate: string | null
  apptClock: string | null
  withName: string | null
  reachOutBy: string | null
  declineLabel: string | null
  laterDate: string | null
  badNumber: boolean
  notReachedFragments: string[]
}

export interface TriageBooked {
  appointmentId: string
  date: string
  clock: string
  withId: string
  withName: string
}

export interface TriageNotReached {
  voicemail: boolean
  text: boolean
  email: boolean
  badNumber: boolean
  note: string
  sendToLsp: boolean
}

export type TriageReached =
  | { kind: 'appointment'; booked: TriageBooked; note: string }
  | { kind: 'quote_request'; producerId: string; followUpDate: string; note: string }
  | { kind: 'declined'; lostReasonId: string; note: string }
  | { kind: 'later'; date: string; note: string }
  | { kind: 'other_service'; note: string }

const OUTCOME_LABELS = {
  advance: 'Yes, they want to talk to a producer',
  decline: 'No, they are not interested',
  defer: 'Later: call them back on a date',
  divert: 'They want to discuss something else',
}

const fieldCls =
  'mt-0.5 block rounded-lg border border-surface-border-strong px-2.5 py-1.5 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash'

function todayPlus(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function TriageCallPanel({
  item,
  team,
  quoters,
  declineReasons,
  myProducerId,
  followUp,
  busy,
  errorText,
  note,
  onSelectionChange,
  onReached,
  onNotReached,
  onSkip,
}: {
  item: TriageItem
  /** Who an appointment can be with. */
  team: TriageTeamMember[]
  /** Producers who prepare quotes. */
  quoters: TriageTeamMember[]
  declineReasons: { id: string; label: string }[]
  myProducerId: string
  /** The voicemail, text and email for a call that does not connect. */
  followUp: FollowUpTouches
  busy: boolean
  errorText: string | null
  /** The history note (edited in the history column), saved with the call. */
  note: string
  onSelectionChange: (selection: TriageSelection | null) => void
  onReached: (r: TriageReached) => void
  onNotReached: (a: TriageNotReached) => void
  onSkip: () => void
}) {
  const [reach, setReach] = useState<'reached' | 'not-reached' | null>(null)
  const [outcome, setOutcome] = useState<CallOutcomeChoiceValue | null>(null)
  const [want, setWant] = useState<TriageWant | null>(null)
  const [quoterId, setQuoterId] = useState('')
  const [reachOutBy, setReachOutBy] = useState(() => todayPlus(2))
  const [declineId, setDeclineId] = useState<string | null>(null)
  const [laterDate, setLaterDate] = useState(() => todayPlus(7))
  const [booking, setBooking] = useState(false)
  const [bookError, setBookError] = useState<string | null>(null)
  const appt = useAppointmentDraft('')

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

  const declineLabel = declineReasons.find((r) => r.id === declineId)?.label ?? null
  const withName =
    want === 'quote'
      ? (quoters.find((m) => m.id === quoterId)?.name ?? null)
      : (team.find((m) => m.id === appt.draft.withId)?.name ?? null)

  // Report the live choice so the history column can preview the entry.
  useEffect(() => {
    if (!reach) {
      onSelectionChange(null)
      return
    }
    onSelectionChange({
      reach,
      outcome: reach === 'reached' ? outcome : null,
      want: outcome === 'advance' ? want : null,
      apptDate: appt.draft.date || null,
      apptClock: appt.draft.clock || null,
      withName,
      reachOutBy: want === 'quote' ? reachOutBy : null,
      declineLabel: outcome === 'decline' ? declineLabel : null,
      laterDate: outcome === 'defer' ? laterDate : null,
      badNumber: reach === 'not-reached' && badNumber,
      notReachedFragments:
        reach === 'not-reached' ? [vmOut.fragment, textOut.fragment, emailOut.fragment].filter(Boolean) : [],
    })
  }, [
    reach, outcome, want, appt.draft, withName, reachOutBy, declineLabel, laterDate, badNumber,
    vmOut.fragment, textOut.fragment, emailOut.fragment, onSelectionChange,
  ])

  const working = busy || booking

  const reachedReady =
    outcome === 'advance'
      ? want === 'appointment'
        ? appt.ready
        : want === 'quote'
          ? quoterId !== '' && reachOutBy >= todayPlus(0)
          : false
      : outcome === 'decline'
        ? declineId != null
        : outcome === 'defer'
          ? laterDate >= todayPlus(0)
          : outcome === 'divert'

  function recordNotReached(sendToLsp: boolean) {
    const parts = [note.trim(), vmOut.note, textOut.note, emailOut.note].filter(Boolean)
    onNotReached({
      voicemail: vmOut.touch,
      text: textOut.touch,
      email: emailOut.touch,
      badNumber,
      note: parts.join(' \u00b7 '),
      sendToLsp,
    })
  }

  async function recordReached() {
    if (!outcome) return
    const trimmed = note.trim()
    if (outcome === 'decline' && declineId) return onReached({ kind: 'declined', lostReasonId: declineId, note: trimmed })
    if (outcome === 'defer') return onReached({ kind: 'later', date: laterDate, note: trimmed })
    if (outcome === 'divert') return onReached({ kind: 'other_service', note: trimmed })
    if (outcome === 'advance' && want === 'quote') {
      return onReached({ kind: 'quote_request', producerId: quoterId, followUpDate: reachOutBy, note: trimmed })
    }
    if (outcome === 'advance' && want === 'appointment') {
      setBooking(true)
      setBookError(null)
      const name = team.find((m) => m.id === appt.draft.withId)?.name ?? 'the producer'
      const result = await bookAppointment({
        customerId: item.customer_id,
        date: appt.draft.date,
        clock: appt.draft.clock,
        producerId: appt.draft.withId,
        durationMinutes: appt.draft.durationMinutes,
        sourceType: 'case',
        sourceId: item.case_id,
        title: `Appointment: ${item.customer_name}`,
        location: item.phone ?? undefined,
        notes: trimmed || undefined,
      })
      setBooking(false)
      if (!result.ok) {
        setBookError(result.error)
        return
      }
      onReached({
        kind: 'appointment',
        note: trimmed,
        booked: {
          appointmentId: result.appointmentId,
          date: appt.draft.date,
          clock: appt.draft.clock,
          withId: appt.draft.withId,
          withName: name,
        },
      })
    }
  }

  const shownError = bookError ?? errorText
  const first = item.first_name ?? item.customer_name

  return (
    <ActionPanel>
      <div className="space-y-3">
        <CallMentorCap heading={`Triage ${first}`}>
          This referral just arrived. Call to find out what they want and gather what a producer needs, then set an
          appointment, hand the producer a quote request, call back on a date, or close it out. Record what they said
          in their own words; the producer explores the rest. The referral and discovery are in the middle column.
        </CallMentorCap>
        <CallContextCard
          label="Triage call"
          reason={
            item.attempts === 0
              ? `Referral arrived ${item.days_waiting === 0 ? 'today' : `${item.days_waiting} ${item.days_waiting === 1 ? 'day' : 'days'} ago`}. Not tried yet.`
              : `${item.attempts} ${item.attempts === 1 ? 'touch' : 'touches'} so far.`
          }
        />
      </div>

      <CallButton phone={item.phone ? formatPhoneDisplay(item.phone) : null} />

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
          setWant(null)
          setBookError(null)
          resetNotReached()
        }}
        disabled={working}
      />

      {reach === 'reached' && (
        <div className="space-y-4">
          <CallOutcomeChoice
            stacked
            labels={OUTCOME_LABELS}
            selected={outcome}
            onSelect={(v) => {
              setOutcome(v)
              setWant(null)
              setBookError(null)
            }}
            disabled={working}
          />

          {outcome === 'advance' && (
            <BinaryChoice
              question="What do they want?"
              options={[
                { value: 'appointment', label: 'An appointment' },
                { value: 'quote', label: 'A quote' },
              ]}
              value={want}
              onChange={setWant}
              disabled={working}
            />
          )}

          {outcome === 'advance' && want === 'appointment' && (
            <AppointmentFields
              api={appt}
              team={team}
              myProducerId={myProducerId}
              customerZoneLabel={item.customer_zone_label}
              busy={working}
              idPrefix="triage"
            />
          )}

          {outcome === 'advance' && want === 'quote' && (
            <div className="flex flex-wrap gap-4">
              <div>
                <label htmlFor="triage-quoter" className="block text-xs font-medium text-ink-secondary">
                  Producer
                </label>
                <select
                  id="triage-quoter"
                  value={quoterId}
                  disabled={working}
                  onChange={(e) => setQuoterId(e.target.value)}
                  className={cn(fieldCls)}
                >
                  <option value="">Pick a producer…</option>
                  {quoters.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="triage-reach-out" className="block text-xs font-medium text-ink-secondary">
                  Reaches out by
                </label>
                <input
                  id="triage-reach-out"
                  type="date"
                  value={reachOutBy}
                  min={todayPlus(0)}
                  disabled={working}
                  onChange={(e) => setReachOutBy(e.target.value)}
                  className={cn(fieldCls)}
                />
              </div>
            </div>
          )}

          {outcome === 'decline' && (
            <OptionChoice
              question="Why not?"
              options={declineReasons.map((r) => ({ value: r.id, label: r.label.replace(/^Not interested — /, '') }))}
              value={declineId}
              onChange={setDeclineId}
              disabled={working}
            />
          )}

          {outcome === 'defer' && (
            <div>
              <label htmlFor="triage-later" className="block text-xs font-medium text-ink-secondary">
                Call back on
              </label>
              <input
                id="triage-later"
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
            doneLabel={
              outcome === 'advance' && want === 'appointment'
                ? 'Book it'
                : outcome === 'advance' && want === 'quote'
                  ? 'Send to the producer'
                  : 'Record call'
            }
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
            scriptLabel="Text"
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
            onDone={() => recordNotReached(false)}
            onSkip={onSkip}
          />
          <div className="space-y-1.5 rounded-xl border border-surface-border p-4">
            <ContextLabel>Send back to the LSP</ContextLabel>
            {item.has_lsp ? (
              <WorkflowButton
                icon={Undo2}
                disabled={working}
                className="w-full justify-center"
                onClick={() => recordNotReached(true)}
              >
                {`Record not reached and send back to ${item.lsp_name ?? 'the LSP'}`}
              </WorkflowButton>
            ) : (
              <p className="text-sm text-ink-secondary">No LSP is on file for this referral, so it cannot be sent back.</p>
            )}
          </div>
        </div>
      )}

      {reach === null && <DoneSkipActions canComplete={false} busy={working} onDone={() => {}} onSkip={onSkip} />}

      {shownError && <p className="text-sm text-status-missing-strong">{shownError}</p>}
    </ActionPanel>
  )
}
