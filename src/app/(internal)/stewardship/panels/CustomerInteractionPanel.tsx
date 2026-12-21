'use client'

/**
 * Customer Interaction, Version B: the recording actions one step at a time.
 * Step 1 asks what happened; the answer opens its own step (channel, the form,
 * a follow-up date, or a one-click outcome). The words that go into history are
 * typed in the history column (the shared HistoryNotesField), and the amber
 * reminder above each commit button points there. Where the note is the whole
 * point of the entry (a message, a follow-up, a signature chase, a refusal) the
 * commit button stays off until something is written.
 */

import { useCallback, useEffect, useState } from 'react'
import {
  Mail, Phone, MessageSquare, Inbox, Reply, Clock, Check, FileText, Hand, Send, CalendarClock,
} from 'lucide-react'
import {
  ActionPanel, WorkflowButton, WorkPanelHeader, QuestionPrompt, DecisionArea, StepTrail, AddNotesReminder,
  CallbackPrecisionFields, useCallbackPrecisionDraft,
  type StepTrailItem,
} from '@/components/workflow'
import { ServicingFormDelivery } from './ServicingFormDelivery'
import { isCallbackDue } from '@/lib/daily-direction/business-calendar'
import { hasExactTime, commitmentSummary, resolveDueDate } from '@/lib/calendar/callback-precision'
import { deriveCustomerZone } from '@/lib/calendar/customer-zone'
import { zoneAbbreviation, createTimeContext } from '@/lib/time'
import { formatPhoneDisplay } from '@/lib/contact-input'
import { type InteractionSelection } from '@/lib/stewardship/customer-history'
import type { Detail, Holding } from '../types'
import { fullName } from '../shared'

type Choice = 'incoming' | 'outgoing' | 'form' | 'follow-up' | 'chase' | 'signed' | 'declined'

const CHANNELS: { id: 'email' | 'call' | 'text'; label: string; icon: typeof Mail }[] = [
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'call', label: 'Phone', icon: Phone },
  { id: 'text', label: 'Text', icon: MessageSquare },
]

/** What to write down for each step. `required` steps cannot be saved without a
 * note, because the note is what the history entry is about. The form and the
 * signed form describe themselves, so for those the note is a reminder only. */
const NOTE_GUIDE: Record<Choice, { required: boolean; line: string }> = {
  incoming: { required: true, line: 'What did the customer say?' },
  outgoing: { required: true, line: 'What did you tell them?' },
  'follow-up': { required: true, line: 'What is the follow-up for?' },
  chase: { required: true, line: 'Who did you reach, or did you leave a message? What did they say about the form?' },
  declined: { required: true, line: 'Why did they decline, and how did they tell us?' },
  form: { required: false, line: 'Anything the customer said about the form is worth writing down.' },
  signed: { required: false, line: 'Anything about how the form came back is worth writing down.' },
}

const REQUIRED_TITLE = 'Write what happened in the notes box before you save.'

export function CustomerInteractionPanel({
  detail, request, busy, note, act, reload, onSelectionChange, historyNote, onHistoryNoteChange, onSignedFormRecorded,
}: {
  detail: Detail
  request: Holding[]
  busy: boolean
  note: string | null
  act: (action: unknown, successNote?: string, opts?: { advanceToNext?: boolean; onSuccess?: () => void }) => void
  reload: () => Promise<void>
  /** Accepted for parity with version A; a resolved outcome advances through `act`. */
  onAdvanceToNext?: () => void
  onSelectionChange?: (selection: InteractionSelection | null) => void
  /** The worker's history note, owned by the task and typed in the history column. */
  historyNote: string
  onHistoryNoteChange: (next: string) => void
  /** The signed form was recorded: open its Servicing Access step on this customer. */
  onSignedFormRecorded?: (itemId: string) => void
}) {
  const name = fullName(detail.customer)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [channel, setChannel] = useState<'email' | 'call' | 'text'>('email')
  const [automated, setAutomated] = useState(false)
  // The follow-up steps own their own when-picker; they report the preview up.
  const [stepPreview, setStepPreview] = useState<InteractionSelection | null>(null)
  const [recBusy, setRecBusy] = useState(false)
  const [localNote, setLocalNote] = useState<string | null>(null)
  const [formMethod, setFormMethod] = useState<'email' | 'postal'>(detail.form_delivery_method ?? 'email')
  const [formAlreadyHeld, setFormAlreadyHeld] = useState(false)
  const [formGenerated, setFormGenerated] = useState(false)
  const [formKey, setFormKey] = useState(0)

  const notes = historyNote.trim()
  const awaitingSignature = detail.queue === 'waiting-for-form' && !detail.form_received_at
  const callbackDue = isCallbackDue(detail.callback_date, null)
  const signatureFollowUpDue =
    awaitingSignature && !!detail.follow_up_due && new Date(detail.follow_up_due).getTime() <= Date.now()
  const followUpDue = callbackDue || signatureFollowUpDue
  const followUpDueDate = awaitingSignature
    ? (detail.follow_up_due ? detail.follow_up_due.slice(0, 10) : null)
    : (detail.callback_date ?? null)

  const incoming = choice === 'incoming'
  const guide = choice ? NOTE_GUIDE[choice] : null
  // A commit that needs a note stays off until one is written.
  const noteOk = !guide?.required || notes.length > 0
  const disabled = busy || recBusy

  const reminder = guide && (
    <AddNotesReminder title={guide.required ? REQUIRED_TITLE : undefined}>{guide.line}</AddNotesReminder>
  )

  const done = (message: string) => {
    onHistoryNoteChange('')
    setChoice(null)
    setLocalNote(message)
  }

  const recordCommunication = useCallback(async () => {
    setRecBusy(true)
    setLocalNote(null)
    try {
      const res = await fetch(`/api/stewardship/${detail.id}/touch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          touch_type: channel,
          notes: notes || undefined,
          direction: incoming ? 'incoming' : 'outgoing',
          automated: incoming ? automated : false,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) { setLocalNote(json?.error ?? 'Could not record the communication.'); return }
      setAutomated(false)
      onHistoryNoteChange('')
      setChoice(null)
      setLocalNote(
        incoming
          ? (json?.data?.engaged ? 'Incoming response recorded. Customer marked engaged.' : 'Incoming response recorded.')
          : 'Outgoing reply recorded.',
      )
      await reload()
    } catch {
      setLocalNote('Network error recording the communication.')
    } finally {
      setRecBusy(false)
    }
  }, [detail.id, channel, notes, incoming, automated, reload, onHistoryNoteChange])

  // The Next History Entry preview follows the open step.
  useEffect(() => {
    if (!onSelectionChange) return
    if (choice === 'incoming' || choice === 'outgoing') {
      onSelectionChange({
        kind: 'communication',
        direction: choice === 'outgoing' ? 'outgoing' : automated ? 'automated' : 'incoming',
        channel, note: notes || null,
      })
    } else if (choice === 'follow-up' || choice === 'chase') {
      onSelectionChange(stepPreview)
    } else if (choice === 'form') {
      onSelectionChange({ kind: 'form', method: formMethod, alreadyHeld: formAlreadyHeld, generated: formGenerated })
    } else if (choice === 'signed') {
      onSelectionChange({ kind: 'authorization' })
    } else if (choice === 'declined') {
      onSelectionChange({ kind: 'refusal' })
    } else {
      onSelectionChange(null)
    }
  }, [onSelectionChange, choice, automated, channel, notes, stepPreview, formMethod, formAlreadyHeld, formGenerated])

  const choices: { id: Choice; label: string; icon: typeof Mail; show: boolean }[] = [
    { id: 'incoming', label: 'They contacted us', icon: Inbox, show: true },
    { id: 'outgoing', label: 'We replied to them', icon: Reply, show: true },
    { id: 'form', label: 'Send the authorization form', icon: Send, show: true },
    { id: 'follow-up', label: 'Set a follow-up date', icon: CalendarClock, show: true },
    { id: 'chase', label: 'Followed up on the signature', icon: Clock, show: awaitingSignature },
    { id: 'signed', label: 'Signed form came back', icon: FileText, show: true },
    { id: 'declined', label: 'They declined', icon: Hand, show: true },
  ]
  const chosen = choices.find(c => c.id === choice)
  const steps: StepTrailItem[] = chosen
    ? [
        { key: 'what', label: 'What happened', summary: chosen.label, state: 'done' },
        { key: 'details', label: 'Details', state: 'current' },
      ]
    : []

  const flash = (note || localNote) && (
    <div className="flex items-center gap-2 rounded-xl border border-status-confirmed-border bg-status-confirmed-soft p-4 text-base text-status-confirmed-strong">
      <Check className="size-5 shrink-0" aria-hidden /> {localNote ?? note}
    </div>
  )

  return (
    <ActionPanel>
      <WorkPanelHeader
        direction="Work this customer interaction"
        mentoring={
          <>
            Record what the customer sent or what you sent back, and set the follow-up you promised.
            Write what happened in the notes box on the right; it is saved with the entry. Keep working
            toward the signed servicing-agent authorization: when it comes back, record it to hand the
            customer to Servicing Access. A refusal stops outreach and can be reversed if the customer
            re-engages. Leaving the customer interaction records nothing.
          </>
        }
      />

      {flash}

      {followUpDue && followUpDueDate && (
        <p className="flex items-center gap-2 rounded-xl border-2 border-status-known-strong bg-status-known-soft p-4 text-base font-semibold text-status-known-strong">
          <Clock className="size-5 shrink-0" aria-hidden /> Follow-up due {followUpDueDate}
        </p>
      )}

      {chosen && <StepTrail steps={steps} onGoTo={() => { setChoice(null); onHistoryNoteChange('') }} />}

      {!chosen && (
        <DecisionArea>
          <QuestionPrompt>What do you need to record?</QuestionPrompt>
          <div className="flex flex-col gap-2">
            {choices.filter(c => c.show).map(c => (
              <WorkflowButton
                key={c.id}
                icon={c.icon}
                selected={false}
                disabled={disabled}
                className="w-full justify-start"
                onClick={() => { setChoice(c.id); setLocalNote(null); setStepPreview(null) }}
              >
                {c.label}
              </WorkflowButton>
            ))}
          </div>
        </DecisionArea>
      )}

      {(choice === 'incoming' || choice === 'outgoing') && (
        <DecisionArea>
          <QuestionPrompt>{incoming ? 'How did they contact us?' : 'How did you reply?'}</QuestionPrompt>
          <div className="flex flex-wrap gap-2">
            {CHANNELS.map(c => (
              <WorkflowButton key={c.id} icon={c.icon} selected={channel === c.id} disabled={disabled} onClick={() => setChannel(c.id)}>
                {c.label}
              </WorkflowButton>
            ))}
          </div>
          {incoming && (
            <label className="flex items-center gap-2 text-sm text-ink-secondary">
              <input
                type="checkbox"
                checked={automated}
                disabled={disabled}
                onChange={e => setAutomated(e.target.checked)}
                className="size-4 rounded border-slate-400 text-teal-600 focus:ring-teal-500"
              />
              Automated reply (out-of-office, delivery receipt), not a real response
            </label>
          )}
          {reminder}
          <WorkflowButton
            icon={CHANNELS.find(c => c.id === channel)?.icon ?? Mail}
            selected
            disabled={disabled || !noteOk}
            onClick={() => void recordCommunication()}
          >
            {recBusy ? 'Recording…' : incoming ? 'Record incoming response' : 'Record outgoing reply'}
          </WorkflowButton>
        </DecisionArea>
      )}

      {choice === 'form' && (
        <ServicingFormDelivery
          key={formKey}
          heading="Send the servicing-agent authorization form"
          detail={detail}
          request={request}
          name={name}
          busy={disabled}
          act={act}
          compact
          beforeConfirm={reminder}
          onMethodChange={setFormMethod}
          onAlreadyHeldChange={setFormAlreadyHeld}
          onGeneratedChange={setFormGenerated}
          confirmLabelFor={(m, alreadyHeld) =>
            alreadyHeld
              ? 'Customer already has the form. Mark complete'
              : m === 'postal' ? 'Form mailed to customer' : 'Form sent to customer'
          }
          onConfirm={(_m, alreadyHeld) => {
            void Promise.resolve(
              act(
                { type: 'form-sent', alreadyHeld, note: notes || undefined },
                alreadyHeld ? 'Customer already has the form. Recorded in history.' : 'Form sent. Recorded in history.',
              ),
            ).then(() => { setFormKey(k => k + 1); onHistoryNoteChange(''); setChoice(null) })
          }}
        />
      )}

      {(choice === 'follow-up' || choice === 'chase') && (
        <FollowUpStep
          key={choice}
          mode={choice}
          detail={detail}
          act={act}
          busy={disabled}
          notes={notes}
          noteOk={noteOk}
          reminder={reminder}
          onPreview={setStepPreview}
          onDone={done}
        />
      )}

      {choice === 'signed' && (
        <DecisionArea>
          <QuestionPrompt>Did the signed authorization come back?</QuestionPrompt>
          {reminder}
          <div>
            <WorkflowButton
              icon={FileText}
              selected
              disabled={disabled}
              onClick={() =>
                act(
                  { type: awaitingSignature ? 'form-received' : 'form-returned', note: notes || undefined },
                  'Signed authorization recorded. Moving to Servicing Access.',
                  onSignedFormRecorded ? { onSuccess: () => onSignedFormRecorded(detail.id) } : { advanceToNext: true },
                )
              }
            >
              Yes, record it
            </WorkflowButton>
          </div>
        </DecisionArea>
      )}

      {choice === 'declined' && (
        <DecisionArea>
          <QuestionPrompt>Did the customer decline?</QuestionPrompt>
          {reminder}
          <div>
            <WorkflowButton
              icon={Hand}
              selected
              disabled={disabled || !noteOk}
              onClick={() =>
                act({ type: 'refuse', note: notes || undefined }, 'Customer refusal recorded. Outreach stopped.', { advanceToNext: true })
              }
            >
              Yes, record the refusal
            </WorkflowButton>
          </div>
        </DecisionArea>
      )}
    </ActionPanel>
  )
}

/**
 * The follow-up steps. "Set a follow-up date" asks only when. "Followed up on the
 * signature" is a conversation with the customer, so it first records how (phone,
 * email, or text) with the note, then asks when the next follow-up is. When is the
 * shared two-way picker used on the call screens: a specific date or recurring
 * days, with an exact time (which becomes an appointment on the calendar), time
 * bands, or any time.
 */
function FollowUpStep({
  mode, detail, act, busy, notes, noteOk, reminder, onPreview, onDone,
}: {
  mode: 'follow-up' | 'chase'
  detail: Detail
  act: (action: unknown, successNote?: string, opts?: { advanceToNext?: boolean; onSuccess?: () => void }) => void
  busy: boolean
  notes: string
  noteOk: boolean
  reminder: React.ReactNode
  onPreview: (selection: InteractionSelection | null) => void
  onDone: (message: string) => void
}) {
  const chase = mode === 'chase'
  const cbDraft = useCallbackPrecisionDraft()
  const [channel, setChannel] = useState<'email' | 'call' | 'text'>('call')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const zone = deriveCustomerZone(detail.customer.state ?? null)?.timeZone ?? null
  const zoneLabel = zone ? zoneAbbreviation(zone, new Date()) : null
  const ctx = createTimeContext({ customerTimeZone: zone })
  const cb = cbDraft.draft
  const dueDate = resolveDueDate(ctx, cb)
  const fullDate = dueDate ? `${dueDate.slice(5, 7)}/${dueDate.slice(8, 10)}/${dueDate.slice(0, 4)}` : null
  const label = commitmentSummary(cb, fullDate)
  const signatureNote = chase && notes ? `Followed up on the signature. ${notes}` : notes

  // Report what saving will record, so the preview follows the picker.
  useEffect(() => {
    if (chase) {
      onPreview({ kind: 'communication', direction: 'outgoing', channel, note: signatureNote || null })
    } else {
      onPreview({ kind: 'follow-up', date: dueDate, label })
    }
  }, [chase, channel, signatureNote, dueDate, label, onPreview])

  async function save() {
    setError(null)
    setSaving(true)
    try {
      if (chase) {
        const res = await fetch(`/api/stewardship/${detail.id}/touch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ touch_type: channel, notes: signatureNote, direction: 'outgoing' }),
        })
        const json = await res.json().catch(() => null)
        if (!res.ok) { setError(json?.error ?? 'Could not record the follow-up.'); return }
      }
      // An exact time is an appointment on the calendar (with an invite to attach
      // in Outlook), exactly as a promised callback is on the call screens.
      if (hasExactTime(cb)) {
        const phone = detail.customer.phone?.trim()
        const res = await fetch('/api/calendar/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customer_id: detail.customer.id,
            date: cb.date,
            clock: cb.clock,
            source_type: 'stewardship_outreach',
            source_id: detail.id,
            location: phone ? formatPhoneDisplay(phone) : undefined,
            notes: notes || undefined,
          }),
        })
        const json = await res.json().catch(() => null)
        if (!res.ok) { setError(json?.error ?? 'Could not save the appointment.'); return }
        if (json?.data?.ics) {
          const a = document.createElement('a')
          a.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(json.data.ics)}`
          a.download = json.data.ics_filename ?? 'appointment.ics'
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
        }
      }
      const action: Record<string, unknown> = {
        type: 'set-follow-up',
        follow_up_date: dueDate,
        follow_up_label: label,
      }
      if (!chase && notes) action.note = notes
      if (cb.timeMode === 'bands' || cb.whenMode === 'recurring') {
        action.callback_windows = { whenMode: cb.whenMode, days: cb.days, bands: cb.bands }
      }
      act(action, label ? `Follow-up recorded for ${label}.` : 'Follow-up recorded.')
      onDone(label ? `Follow-up recorded for ${label}.` : 'Follow-up recorded.')
    } catch {
      setError('Could not reach the server.')
    } finally {
      setSaving(false)
    }
  }

  const off = busy || saving
  return (
    <DecisionArea>
      {chase && (
        <>
          <QuestionPrompt>How did you follow up?</QuestionPrompt>
          <div className="flex flex-wrap gap-2">
            {CHANNELS.map(c => (
              <WorkflowButton key={c.id} icon={c.icon} selected={channel === c.id} disabled={off} onClick={() => setChannel(c.id)}>
                {c.label}
              </WorkflowButton>
            ))}
          </div>
        </>
      )}
      <QuestionPrompt>{chase ? 'When is the next follow-up?' : 'When will you follow up?'}</QuestionPrompt>
      <CallbackPrecisionFields api={cbDraft} busy={off} idPrefix="ci-fu" customerZoneLabel={zoneLabel} />
      {error && <p className="text-sm text-status-missing-strong">{error}</p>}
      {reminder}
      <div>
        <WorkflowButton
          icon={Check}
          selected
          disabled={off || !noteOk || cbDraft.validation.status !== 'valid'}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : hasExactTime(cb) ? 'Save appointment and download invite' : chase ? 'Record the follow-up' : 'Set follow-up'}
        </WorkflowButton>
      </div>
    </DecisionArea>
  )
}