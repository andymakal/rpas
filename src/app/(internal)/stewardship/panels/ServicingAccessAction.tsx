'use client'

/**
 * Servicing Access: the signed-authorization stage, one step at a time.
 *
 *   1. Save the signed form (upload it to the customer's documents; this also
 *      records receipt when the customer was opened by search).
 *   2. Email the carrier (download the saved form to attach, open the prepared
 *      carrier email, confirm it was sent = submit-to-carrier).
 *   3. Carrier confirms (confirm each policy as the carrier confirms it, record a
 *      follow-up with the carrier, or record a correction the carrier asked for).
 *
 * The step trail shows only steps behind the current one plus the current one,
 * and a check always means the step was actually recorded. The worker's words go
 * in the history notes box in the history column; the amber reminder above each
 * commit points there. When every policy is confirmed, the existing handoff opens
 * the customer's determination.
 */

import { useEffect, useRef, useState } from 'react'
import {
  Check, Upload, Download, Loader2, Mail, CircleAlert, ShieldCheck, ShieldAlert, Clock,
  MessageSquareWarning, BadgeCheck, Send,
} from 'lucide-react'
import {
  ActionPanel, WorkflowButton, WorkPanelHeader, QuestionPrompt, DecisionArea, StepTrail,
  AddNotesReminder, type StepTrailItem,
} from '@/components/workflow'
import {
  carrierEmailSubject, carrierEmailMessage, uniqueCarriers, resolveCarrierRecipient,
} from '@/lib/stewardship/carrier-email'
import { openPreparedEmail, type PreparedEmail } from '@/lib/email/prepared-email'
import { isPermanent } from '@/lib/policies/product-type'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import type { Detail, Holding } from '../types'
import { fullName, shortDate } from '../shared'

type StepKey = 'save' | 'email' | 'confirm'
type CarrierAnswer = 'confirmed' | 'follow-up' | 'correction'

const STEP_LABELS: Record<StepKey, string> = {
  save: 'Save signed form',
  email: 'Email the carrier',
  confirm: 'Carrier confirms',
}

const REQUIRED_TITLE = 'Write what happened in the notes box before you save.'

export function ServicingAccessAction({
  detail, request, busy, note, act, reload, historyNote, onHistoryNoteChange, onPreviewChange,
}: {
  detail: Detail
  request: Holding[]
  busy: boolean
  note: string | null
  act: (action: unknown, successNote?: string, opts?: { advanceToNext?: boolean; onSuccess?: () => void }) => void
  /** Refresh the task (history) after an upload, which does not go through act. */
  reload: () => Promise<void>
  /** The worker's history note, owned by the task and typed in the history column. */
  historyNote: string
  onHistoryNoteChange: (next: string) => void
  /** What saving the current step will record, for the Next History Entry card. */
  onPreviewChange: (preview: NextHistoryEntryPreview | null) => void
}) {
  const name = fullName(detail.customer)
  const notes = historyNote.trim()

  // Durable facts decide which steps are done.
  const received = !!detail.form_received_at
  const submitted = detail.queue === 'waiting-for-carrier'
  const [onFile, setOnFile] = useState(!!detail.authorization_on_file)
  // A customer already sent to the carrier is past saving, even without an upload.
  const saveDone = (onFile && received) || submitted
  const firstOpen: StepKey = !saveDone ? 'save' : !submitted ? 'email' : 'confirm'
  const [viewing, setViewing] = useState<StepKey | null>(null)
  const step: StepKey = viewing ?? firstOpen
  const order: StepKey[] = ['save', 'email', 'confirm']
  const steps: StepTrailItem[] = order
    .slice(0, order.indexOf(step) + 1)
    .map(k => ({
      key: k,
      label: STEP_LABELS[k],
      state: k === step ? 'current' : 'done',
      summary: k === 'save' && k !== step ? 'Saved to documents'
        : k === 'email' && k !== step ? (detail.submitted_at ? `Sent ${shortDate(detail.submitted_at)}` : 'Sent')
        : null,
    }))

  const [answer, setAnswer] = useState<CarrierAnswer | null>(null)
  const [emailOpened, setEmailOpened] = useState(false)

  const carriers = uniqueCarriers(request.map(h => h.carrier))
  const pending = request.filter(h => h.sa_status !== 'confirmed')
  const confirmedPolicies = request.filter(h => h.sa_status === 'confirmed')
  const followUpDue = submitted && !!detail.follow_up_due && new Date(detail.follow_up_due).getTime() <= Date.now()

  // The Next History Entry follows the step on screen.
  useEffect(() => {
    let p: NextHistoryEntryPreview | null = null
    if (step === 'save') {
      p = received
        ? { summary: 'Authorization Saved', description: 'Signed servicing-agent authorization saved to the customer\u2019s documents.' }
        : { summary: 'Authorization Received', description: 'Signed servicing-agent authorization received and saved to the customer\u2019s documents.' }
    } else if (step === 'email') {
      p = { summary: 'Submitted to Carrier', description: 'Signed servicing-agent authorization submitted to the carrier for processing.' }
    } else if (answer === 'confirmed') {
      p = { summary: 'Servicing Access Confirmed', description: 'Carrier confirmed servicing access on the policy you confirm.' }
    } else if (answer === 'follow-up') {
      p = { summary: 'Carrier Follow-up', description: 'Followed up with the carrier on servicing-agent confirmation (still outstanding).' }
    } else if (answer === 'correction') {
      p = { summary: 'Carrier Correction', description: 'Carrier requested a correction.' }
    }
    onPreviewChange(p)
  }, [step, answer, received, onPreviewChange])

  const pickStep = (k: string) => { setViewing(k as StepKey); setAnswer(null); onHistoryNoteChange('') }

  const flash = note && (
    <div className="flex items-center gap-2 rounded-xl border border-status-confirmed-border bg-status-confirmed-soft p-4 text-base text-status-confirmed-strong">
      <Check className="size-5 shrink-0" aria-hidden /> {note}
    </div>
  )

  const direction = step === 'save' ? 'Save the signed form'
    : step === 'email' ? 'Email the carrier'
    : 'Record what the carrier said'

  return (
    <ActionPanel>
      <WorkPanelHeader
        direction={direction}
        mentoring={
          <>
            Three steps for each customer. Save the signed authorization to the customer&apos;s documents.
            Email it to the carrier: download the saved form, open the prepared email, attach the form and send
            it, then say it was sent. Then record what the carrier says: confirm each policy as the carrier
            confirms it, record a follow-up when you check on it (the next one comes due in seven days), or record
            a correction the carrier asked for. When every policy is confirmed, the customer opens in
            determination.
          </>
        }
      />

      {flash}

      {detail.carrier_correction && (
        <div className="space-y-1 rounded-xl border-2 border-status-known-strong bg-status-known-soft p-4">
          <p className="flex items-center gap-2 text-base font-semibold text-status-known-strong">
            <MessageSquareWarning className="size-5 shrink-0" aria-hidden /> Carrier asked for a correction
          </p>
          <p className="text-base text-ink">{detail.carrier_correction}</p>
        </div>
      )}
      {followUpDue && !detail.carrier_correction && (
        <p className="flex items-center gap-2 rounded-xl border-2 border-status-known-strong bg-status-known-soft p-4 text-base font-semibold text-status-known-strong">
          <Clock className="size-5 shrink-0" aria-hidden /> Carrier follow-up due {shortDate(detail.follow_up_due!)}
        </p>
      )}

      <StepTrail steps={steps} onGoTo={pickStep} />

      {step === 'save' && (
        <SaveStep
          detail={detail}
          busy={busy}
          onFile={onFile}
          onUploaded={() => { setOnFile(true); void reload() }}
          reminder={<AddNotesReminder>How the signed form came back, if it matters.</AddNotesReminder>}
          onContinue={() => {
            if (!received) {
              act(
                { type: detail.queue === 'waiting-for-form' ? 'form-received' : 'form-returned', note: notes || undefined },
                'Signed form saved. Email the carrier next.',
                { onSuccess: () => { setViewing(null); onHistoryNoteChange('') } },
              )
            } else {
              setViewing(null)
            }
          }}
        />
      )}

      {step === 'email' && (
        <EmailStep
          detail={detail}
          request={request}
          name={name}
          carriers={carriers}
          busy={busy}
          submitted={submitted}
          emailOpened={emailOpened}
          onEmailOpened={() => setEmailOpened(true)}
          reminder={<AddNotesReminder>Who you sent it to, if it went somewhere other than usual.</AddNotesReminder>}
          onSent={() => act(
            { type: 'submit-to-carrier', note: notes || undefined },
            'Sent to the carrier. Next customer.',
            { advanceToNext: true },
          )}
        />
      )}

      {step === 'confirm' && (
        <DecisionArea>
          <QuestionPrompt>What did the carrier say?</QuestionPrompt>
          <div className="flex flex-col gap-2">
            {([
              { id: 'confirmed', label: 'They confirmed a policy', icon: BadgeCheck },
              { id: 'follow-up', label: 'Still processing: I followed up', icon: Clock },
              { id: 'correction', label: 'They need a correction', icon: MessageSquareWarning },
            ] as const).map(o => (
              <WorkflowButton
                key={o.id}
                icon={o.icon}
                selected={answer === o.id}
                disabled={busy}
                className="w-full justify-start"
                onClick={() => setAnswer(answer === o.id ? null : o.id)}
              >
                {o.label}
              </WorkflowButton>
            ))}
          </div>

          {answer === 'confirmed' && (
            <div className="space-y-2">
              {pending.map(h => (
                <PolicyRow key={h.id} h={h}>
                  <WorkflowButton
                    icon={Check}
                    selected
                    disabled={busy}
                    onClick={() => act(
                      { type: 'carrier-confirmed', policy_id: h.id, note: notes || undefined },
                      `${h.policy_number} confirmed.`,
                      { onSuccess: () => onHistoryNoteChange('') },
                    )}
                  >
                    Confirm
                  </WorkflowButton>
                </PolicyRow>
              ))}
              {confirmedPolicies.map(h => (
                <PolicyRow key={h.id} h={h}>
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-status-confirmed-strong">
                    <Check className="size-4" aria-hidden /> Confirmed
                  </span>
                </PolicyRow>
              ))}
              <AddNotesReminder>Who at the carrier confirmed it, if you have a name or reference.</AddNotesReminder>
            </div>
          )}

          {answer === 'follow-up' && (
            <>
              <AddNotesReminder title={REQUIRED_TITLE}>
                Who you spoke with or wrote to, and what they said about timing.
              </AddNotesReminder>
              <div>
                <WorkflowButton
                  icon={Check}
                  selected
                  disabled={busy || !notes}
                  onClick={() => act(
                    { type: 'record-follow-up', note: notes },
                    'Carrier follow-up recorded. Next customer.',
                    { advanceToNext: true },
                  )}
                >
                  Record follow-up. Next customer
                </WorkflowButton>
              </div>
            </>
          )}

          {answer === 'correction' && (
            <>
              <AddNotesReminder title={REQUIRED_TITLE}>
                What the carrier needs before they can confirm.
              </AddNotesReminder>
              <div>
                <WorkflowButton
                  icon={Check}
                  selected
                  disabled={busy || !notes}
                  onClick={() => act(
                    { type: 'carrier-correction', note: notes },
                    'Correction recorded.',
                    { onSuccess: () => { setAnswer(null); onHistoryNoteChange('') } },
                  )}
                >
                  Record correction
                </WorkflowButton>
              </div>
            </>
          )}
        </DecisionArea>
      )}
    </ActionPanel>
  )
}

function PolicyRow({ h, children }: { h: Holding; children: React.ReactNode }) {
  const done = h.sa_status === 'confirmed'
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-card p-3">
      <div className="flex items-center gap-2">
        {done
          ? <ShieldCheck className="size-4 text-status-confirmed-strong" aria-hidden />
          : <ShieldAlert className="size-4 text-status-known-strong" aria-hidden />}
        <span className="font-mono text-base text-ink">{h.policy_number}</span>
        <span className="text-sm text-ink-supporting">{isPermanent(h.product_type) ? 'Permanent' : 'Term / other'}</span>
      </div>
      {children}
    </div>
  )
}

/** Step 1: save the signed form to the customer's documents. */
function SaveStep({
  detail, busy, onFile, onUploaded, reminder, onContinue,
}: {
  detail: Detail
  busy: boolean
  onFile: boolean
  onUploaded: () => void
  reminder: React.ReactNode
  onContinue: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function upload(file: File) {
    setErr(null)
    setUploading(true)
    try {
      const body = new FormData()
      body.set('file', file)
      const res = await fetch(`/api/stewardship/${detail.id}/authorization`, { method: 'POST', body })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(json.error ?? 'Upload failed.'); return }
      onUploaded()
    } catch {
      setErr('Network error during upload.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <DecisionArea>
      <QuestionPrompt>{onFile ? 'Signed form saved. Ready to email the carrier?' : 'Upload the signed form'}</QuestionPrompt>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.currentTarget.value = '' }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <WorkflowButton
          icon={uploading ? Loader2 : Upload}
          selected={!onFile}
          disabled={busy || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? 'Uploading\u2026' : onFile ? 'Replace signed form' : 'Upload signed form'}
        </WorkflowButton>
        {onFile && <OpenSavedForm detailId={detail.id} label="Open saved form" />}
      </div>
      {onFile && (
        <p className="flex items-center gap-1.5 text-base text-status-confirmed-strong">
          <Check className="size-4" aria-hidden /> Saved to the customer&apos;s documents
        </p>
      )}
      {err && <p className="text-sm text-status-missing-strong">{err}</p>}
      {reminder}
      <div>
        <WorkflowButton icon={Check} selected disabled={busy || !onFile} onClick={onContinue}>
          Yes, next: email the carrier
        </WorkflowButton>
      </div>
    </DecisionArea>
  )
}

/** Download / open the saved signed form (to look at it or attach it). */
function OpenSavedForm({ detailId, label }: { detailId: string; label: string }) {
  const [opening, setOpening] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function open() {
    setErr(null)
    setOpening(true)
    try {
      const res = await fetch(`/api/stewardship/${detailId}/authorization`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(json.error ?? 'Could not open the saved form.'); return }
      if (json?.data?.url) window.open(json.data.url as string, '_blank', 'noopener')
    } catch {
      setErr('Network error opening the saved form.')
    } finally {
      setOpening(false)
    }
  }
  return (
    <span className="inline-flex flex-col">
      <WorkflowButton icon={opening ? Loader2 : Download} selected={false} disabled={opening} onClick={() => void open()}>
        {opening ? 'Opening\u2026' : label}
      </WorkflowButton>
      {err && <span className="mt-1 text-sm text-status-missing-strong">{err}</span>}
    </span>
  )
}

/** Step 2: email the signed form to the carrier and say it was sent. */
function EmailStep({
  detail, request, name, carriers, busy, submitted, emailOpened, onEmailOpened, reminder, onSent,
}: {
  detail: Detail
  request: Holding[]
  name: string
  carriers: string[]
  busy: boolean
  submitted: boolean
  emailOpened: boolean
  onEmailOpened: () => void
  reminder: React.ReactNode
  onSent: () => void
}) {
  const policyNumbers = request.map(h => h.policy_number).filter(Boolean)
  const recipient = resolveCarrierRecipient(carriers)
  const email: PreparedEmail = {
    to: recipient ?? null,
    cc: [],
    subject: carrierEmailSubject(carriers),
    body: carrierEmailMessage({ carriers, policyNumbers, customerName: name }),
  }
  return (
    <DecisionArea>
      <QuestionPrompt>Send the signed form to {carriers.length > 0 ? carriers.join(', ') : 'the carrier'}</QuestionPrompt>
      {policyNumbers.length > 0 && (
        <p className="text-base text-ink">
          One form covers <span className="font-mono font-semibold">{policyNumbers.join(', ')}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <OpenSavedForm detailId={detail.id} label="Download signed form" />
        <WorkflowButton
          icon={Mail}
          selected={!emailOpened}
          disabled={busy || submitted}
          onClick={() => { openPreparedEmail(email); onEmailOpened() }}
        >
          Open carrier email
        </WorkflowButton>
      </div>
      <p className="flex items-start gap-2 rounded-lg border border-status-known-border bg-status-known-soft p-3 text-base text-status-known-strong">
        <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        <span>
          Attach the signed form in Outlook before you send.
          {!recipient && ' Add the carrier\u2019s address; none is on file.'}
        </span>
      </p>
      {reminder}
      <div>
        <WorkflowButton icon={Send} selected disabled={busy || submitted || !emailOpened} onClick={onSent}>
          Email sent. Next customer
        </WorkflowButton>
      </div>
    </DecisionArea>
  )
}
