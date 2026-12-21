'use client'

/**
 * Customer Interaction, Version B: the same recording actions as
 * CustomerInteractionAction, one step at a time. Step 1 asks what happened;
 * the answer opens its own step (channel and notes, the form, a follow-up
 * date, or a one-click outcome). Recording a message returns to step 1 so the
 * next thing can be recorded. Nothing here changes what is saved.
 */

import { useCallback, useEffect, useState } from 'react'
import {
  Mail, Phone, MessageSquare, Inbox, Reply, Clock, Check, FileText, Hand, ArrowLeft, Send, CalendarClock,
} from 'lucide-react'
import {
  ActionPanel, WorkflowButton, WorkPanelHeader, QuestionPrompt, DecisionArea, StepTrail, type StepTrailItem,
} from '@/components/workflow'
import { ServicingFormDelivery } from './ServicingFormDelivery'
import { isCallbackDue } from '@/lib/daily-direction/business-calendar'
import { type InteractionSelection } from '@/lib/stewardship/customer-history'
import type { Detail, Holding } from '../types'
import { fullName } from '../shared'

type Choice = 'incoming' | 'outgoing' | 'form' | 'follow-up' | 'chase' | 'signed' | 'declined'

const CHANNELS: { id: 'email' | 'call' | 'text'; label: string; icon: typeof Mail }[] = [
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'call', label: 'Phone', icon: Phone },
  { id: 'text', label: 'Text', icon: MessageSquare },
]

export function CustomerInteractionPanel({
  detail, request, busy, note, act, reload, onAdvanceToNext, onSelectionChange,
}: {
  detail: Detail
  request: Holding[]
  busy: boolean
  note: string | null
  act: (action: unknown, successNote?: string, opts?: { advanceToNext?: boolean }) => void
  reload: () => Promise<void>
  onAdvanceToNext?: () => void
  onSelectionChange?: (selection: InteractionSelection | null) => void
}) {
  const name = fullName(detail.customer)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [channel, setChannel] = useState<'email' | 'call' | 'text'>('email')
  const [automated, setAutomated] = useState(false)
  const [notes, setNotes] = useState('')
  const [followUpDate, setFollowUpDate] = useState('')
  const [recBusy, setRecBusy] = useState(false)
  const [localNote, setLocalNote] = useState<string | null>(null)
  const [formMethod, setFormMethod] = useState<'email' | 'postal'>(detail.form_delivery_method ?? 'email')
  const [formAlreadyHeld, setFormAlreadyHeld] = useState(false)
  const [formGenerated, setFormGenerated] = useState(false)
  const [formKey, setFormKey] = useState(0)

  const awaitingSignature = detail.queue === 'waiting-for-form' && !detail.form_received_at
  const callbackDue = isCallbackDue(detail.callback_date, null)
  const signatureFollowUpDue =
    awaitingSignature && !!detail.follow_up_due && new Date(detail.follow_up_due).getTime() <= Date.now()
  const followUpDue = callbackDue || signatureFollowUpDue
  const followUpDueDate = awaitingSignature
    ? (detail.follow_up_due ? detail.follow_up_due.slice(0, 10) : null)
    : (detail.callback_date ?? null)

  const incoming = choice === 'incoming'

  const recordCommunication = useCallback(async () => {
    setRecBusy(true)
    setLocalNote(null)
    try {
      const res = await fetch(`/api/stewardship/${detail.id}/touch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          touch_type: channel,
          notes: notes.trim() || undefined,
          direction: incoming ? 'incoming' : 'outgoing',
          automated: incoming ? automated : false,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) { setLocalNote(json?.error ?? 'Could not record the communication.'); return }
      setNotes('')
      setAutomated(false)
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
  }, [detail.id, channel, notes, incoming, automated, reload])

  // The Next History Entry preview follows the open step.
  useEffect(() => {
    if (!onSelectionChange) return
    if (choice === 'incoming' || choice === 'outgoing') {
      onSelectionChange({
        kind: 'communication',
        direction: choice === 'outgoing' ? 'outgoing' : automated ? 'automated' : 'incoming',
        channel, note: notes.trim() || null,
      })
    } else if (choice === 'follow-up') {
      onSelectionChange({ kind: 'follow-up', date: followUpDate || null })
    } else if (choice === 'form') {
      onSelectionChange({ kind: 'form', method: formMethod, alreadyHeld: formAlreadyHeld, generated: formGenerated })
    } else if (choice === 'signed') {
      onSelectionChange({ kind: 'authorization' })
    } else if (choice === 'declined') {
      onSelectionChange({ kind: 'refusal' })
    } else {
      onSelectionChange(null)
    }
  }, [onSelectionChange, choice, automated, channel, notes, followUpDate, formMethod, formAlreadyHeld, formGenerated])

  const choices: { id: Choice; label: string; icon: typeof Mail; show: boolean }[] = [
    { id: 'incoming', label: 'They contacted us', icon: Inbox, show: true },
    { id: 'outgoing', label: 'We replied to them', icon: Reply, show: true },
    { id: 'form', label: 'Send the authorization form', icon: Send, show: true },
    { id: 'follow-up', label: 'Set a follow-up date', icon: CalendarClock, show: true },
    { id: 'chase', label: 'We followed up on the signature', icon: Clock, show: awaitingSignature },
    { id: 'signed', label: 'Signed authorization came back', icon: FileText, show: true },
    { id: 'declined', label: 'They declined', icon: Hand, show: true },
  ]
  const chosen = choices.find(c => c.id === choice)
  const steps: StepTrailItem[] = chosen
    ? [
        { key: 'what', label: 'What happened', summary: chosen.label, state: 'done' },
        { key: 'details', label: 'Details', state: 'current' },
      ]
    : [{ key: 'what', label: 'What happened', state: 'current' }]

  const flash = (note || localNote) && (
    <div className="flex items-center gap-2 rounded-xl border border-status-confirmed-border bg-status-confirmed-soft p-4 text-base text-status-confirmed-strong">
      <Check className="size-5 shrink-0" aria-hidden /> {localNote ?? note}
    </div>
  )

  const disabled = busy || recBusy

  return (
    <ActionPanel heading={null}>
      <WorkPanelHeader
        direction="Work this conversation"
        mentoring={
          <>
            Record what the customer sent or what you sent back, and set the follow-up you promised.
            Keep working toward the signed servicing-agent authorization: when it comes back, record
            it to hand the customer to Servicing Access. A refusal stops outreach and can be reversed
            if the customer re-engages. Leaving the conversation records nothing.
          </>
        }
      />

      {flash}

      {followUpDue && followUpDueDate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-status-known-strong bg-status-known-soft p-4">
          <p className="flex items-center gap-2 text-base font-semibold text-status-known-strong">
            <Clock className="size-5 shrink-0" aria-hidden /> Follow-up due {followUpDueDate}
          </p>
          <WorkflowButton
            icon={Check}
            selected={false}
            disabled={disabled}
            onClick={() => act({ type: 'complete-follow-up' }, 'Follow-up completed. It will not show overdue unless you schedule another.')}
          >
            Mark follow-up done
          </WorkflowButton>
        </div>
      )}

      {chosen && <StepTrail steps={steps} onGoTo={() => setChoice(null)} />}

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
                onClick={() => { setChoice(c.id); setLocalNote(null) }}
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
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder={incoming ? 'What did the customer say?' : 'What did you reply?'}
            rows={3}
            className="w-full rounded-lg border border-surface-border-strong bg-surface-card px-3 py-2 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40"
          />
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
          <WorkflowButton
            icon={CHANNELS.find(c => c.id === channel)?.icon ?? Mail}
            selected
            disabled={disabled}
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
                { type: 'form-sent', alreadyHeld },
                alreadyHeld ? 'Customer already has the form. Recorded in history.' : 'Form sent. Recorded in history.',
              ),
            ).then(() => { setFormKey(k => k + 1); setChoice(null) })
          }}
        />
      )}

      {choice === 'follow-up' && (
        <DecisionArea>
          <QuestionPrompt>When will you follow up?</QuestionPrompt>
          <input
            id="ci-followup"
            type="date"
            aria-label="Follow-up date"
            value={followUpDate}
            onChange={e => setFollowUpDate(e.target.value)}
            className="rounded-lg border border-surface-border-strong bg-surface-card px-3 py-2 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40"
          />
          <div>
            <WorkflowButton
              icon={Check}
              selected
              disabled={disabled || !followUpDate}
              onClick={() => {
                act({ type: 'set-follow-up', follow_up_date: followUpDate }, 'Follow-up recorded. It will surface when due.')
                setFollowUpDate('')
                setChoice(null)
              }}
            >
              Set follow-up
            </WorkflowButton>
          </div>
        </DecisionArea>
      )}

      {choice === 'chase' && (
        <DecisionArea>
          <QuestionPrompt>Did you follow up on the signature?</QuestionPrompt>
          <div>
            <WorkflowButton
              icon={Clock}
              selected
              disabled={disabled}
              onClick={() => {
                act({ type: 'record-follow-up' }, 'Follow-up recorded. Next one scheduled.')
                setChoice(null)
              }}
            >
              Yes, record the follow-up
            </WorkflowButton>
          </div>
        </DecisionArea>
      )}

      {choice === 'signed' && (
        <DecisionArea>
          <QuestionPrompt>Did the signed authorization come back?</QuestionPrompt>
          <div>
            <WorkflowButton
              icon={FileText}
              selected
              disabled={disabled}
              onClick={() =>
                act(
                  { type: awaitingSignature ? 'form-received' : 'form-returned' },
                  'Signed authorization recorded. Moving to Servicing Access.',
                  { advanceToNext: true },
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
          <div>
            <WorkflowButton
              icon={Hand}
              selected
              disabled={disabled}
              onClick={() =>
                act({ type: 'refuse' }, 'Customer refusal recorded. Outreach stopped.', { advanceToNext: true })
              }
            >
              Yes, record the refusal
            </WorkflowButton>
          </div>
        </DecisionArea>
      )}

      {onAdvanceToNext && (
        <WorkflowButton icon={ArrowLeft} selected={false} disabled={disabled} onClick={onAdvanceToNext}>
          Back to Conversations
        </WorkflowButton>
      )}
    </ActionPanel>
  )
}
