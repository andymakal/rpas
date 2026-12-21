'use client'

/**
 * Servicing Access, Version B. Two screens share this panel:
 *
 *   Receive Signed Forms (stage 'receive'): save the signed form, then email it
 *   to the carrier. Opening the carrier email also downloads the saved form, so
 *   it is the first file Outlook offers under Attach File. "Email sent" is the
 *   submit-to-carrier transition and moves to the next customer.
 *
 *   Confirm with the Carrier (stage 'carrier'): does the carrier show us as the
 *   servicing agent? Confirm each policy, record a follow-up, or record a
 *   correction. The last confirmation opens the customer's determination.
 *
 * Wording is generic ("the carrier"): the worker knows who they send it to.
 * No narration of what the system does; the how-to is in the mentoring cap. The
 * worker's words go in the history notes box in the history column.
 */

import { useEffect, useRef, useState } from 'react'
import {
  Check, Upload, ExternalLink, Loader2, Mail, Clock, MessageSquareWarning, Send,
  ShieldCheck, ShieldAlert,
} from 'lucide-react'
import {
  ActionPanel, WorkflowButton, WorkPanelHeader, QuestionPrompt, DecisionArea, StepTrail,
  AddNotesReminder, type StepTrailItem,
} from '@/components/workflow'
import { openPreparedEmail } from '@/lib/email/prepared-email'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import type { Detail, Holding } from '../types'
import { shortDate } from '../shared'

type StepKey = 'save' | 'email'
type CarrierAnswer = 'follow-up' | 'correction'

const STEP_LABELS: Record<StepKey, string> = {
  save: 'Save signed form',
  email: 'Email the carrier',
}

const REQUIRED_TITLE = 'Write what happened in the notes box before you save.'

/** The carrier email: a subject line only. The carrier processes the attached form. */
const CARRIER_EMAIL = { to: null, cc: [], subject: 'Servicing Agent Authorization Form', body: '' }

export function ServicingAccessAction({
  detail, request, busy, note, act, reload, historyNote, onHistoryNoteChange, onPreviewChange, stage = 'receive',
}: {
  /** Receive Signed Forms or Confirm with the Carrier. */
  stage?: 'receive' | 'carrier'
  detail: Detail
  request: Holding[]
  busy: boolean
  /** The task's last message. Nothing here passes a success message, so this is
   * only ever an error from a failed save. */
  note: string | null
  act: (action: unknown, successNote?: string, opts?: { advanceToNext?: boolean; onSuccess?: () => void }) => void
  /** Refresh the task (history) after an upload, which does not go through act. */
  reload: () => Promise<void>
  historyNote: string
  onHistoryNoteChange: (next: string) => void
  onPreviewChange: (preview: NextHistoryEntryPreview | null) => void
}) {
  const notes = historyNote.trim()
  const received = !!detail.form_received_at
  const submitted = detail.queue === 'waiting-for-carrier'
  const carrierStage = stage === 'carrier' || submitted
  const [onFile, setOnFile] = useState(!!detail.authorization_on_file)
  const [viewing, setViewing] = useState<StepKey | null>(null)
  const step: StepKey = viewing ?? (onFile && received ? 'email' : 'save')
  const [answer, setAnswer] = useState<CarrierAnswer | null>(null)
  // Policies the worker has ticked as confirmed. Nothing is saved until the
  // worker commits (all confirmed, or a follow-up / correction for the rest).
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState<string | null>(null)

  // The Next History Entry follows what saving will record.
  useEffect(() => {
    let p: NextHistoryEntryPreview | null = null
    if (!carrierStage) {
      p = step === 'save'
        ? { summary: 'Authorization Saved', description: 'Signed servicing-agent authorization saved to the customer\u2019s documents.' }
        : { summary: 'Submitted to Carrier', description: 'Signed servicing-agent authorization submitted to the carrier for processing.' }
    } else if (answer === 'follow-up') {
      p = { summary: 'Carrier Follow-up', description: 'Followed up with the carrier on servicing-agent confirmation (still outstanding).' }
    } else if (answer === 'correction') {
      p = { summary: 'Carrier Correction', description: 'Carrier requested a correction.' }
    } else {
      p = { summary: 'Servicing Access Confirmed', description: 'Carrier confirmed servicing access on the policy you confirm.' }
    }
    onPreviewChange(p)
  }, [carrierStage, step, answer, onPreviewChange])

  const error = note && (
    <p className="rounded-xl border border-status-missing-border bg-status-missing-soft p-3 text-base text-status-missing-strong">{note}</p>
  )

  if (carrierStage) {
    const pending = request.filter(h => h.sa_status !== 'confirmed')
    const confirmed = request.filter(h => h.sa_status === 'confirmed')
    const followUpDue = !!detail.follow_up_due && new Date(detail.follow_up_due).getTime() <= Date.now()
    const allChecked = pending.length > 0 && pending.every(h => checked.has(h.id))
    const off = busy || saving
    const toggle = (id: string) => setChecked(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
    // Save the ticked confirmations, one request per policy.
    const saveConfirmations = async (ids: string[]): Promise<boolean> => {
      for (const policyId of ids) {
        const res = await fetch(`/api/stewardship/${detail.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: { type: 'carrier-confirmed', policy_id: policyId } }),
        })
        if (!res.ok) {
          const json = await res.json().catch(() => null)
          setSaveErr(json?.error ?? 'Could not save a confirmation.')
          return false
        }
      }
      return true
    }
    // Every policy confirmed: save them and move to the next customer. The last
    // one goes through the task so the screen moves on when it is saved.
    const commitAll = async () => {
      setSaveErr(null)
      setSaving(true)
      const ids = pending.map(h => h.id)
      const ok = await saveConfirmations(ids.slice(0, -1))
      setSaving(false)
      if (!ok) return
      act(
        { type: 'carrier-confirmed', policy_id: ids[ids.length - 1], note: notes || undefined },
        undefined,
        { advanceToNext: true },
      )
    }
    // Follow-up or correction for the rest: save any ticked confirmations first.
    const thenRecord = async (action: Record<string, unknown>, opts: { advanceToNext?: boolean; onSuccess?: () => void }) => {
      setSaveErr(null)
      setSaving(true)
      const ok = await saveConfirmations(pending.filter(h => checked.has(h.id)).map(h => h.id))
      setSaving(false)
      if (!ok) return
      act(action, undefined, opts)
    }
    return (
      <ActionPanel>
        <WorkPanelHeader
          direction="Check with the carrier"
          mentoring="Check whether the carrier shows us as servicing agent. Tick Confirmed on each policy they show. When every policy is ticked, save it and move on. If some are not there yet, record a follow-up or a correction."
        />
        {error}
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
        <DecisionArea>
          {detail.submitted_at && (
            <p className="text-base text-ink-secondary">Sent to the carrier {shortDate(detail.submitted_at)}</p>
          )}
          <QuestionPrompt>Does the carrier show we are the servicing agent?</QuestionPrompt>
          {/* One line per policy. Tick each one the carrier shows; nothing is
              saved until every policy is ticked (then "All confirmed") or the
              worker records a follow-up or correction for the rest. */}
          <div className="space-y-2">
            {pending.map(h => (
              <PolicyRow key={h.id} h={h}>
                <WorkflowButton
                  icon={Check}
                  selected={checked.has(h.id)}
                  disabled={off}
                  onClick={() => toggle(h.id)}
                >
                  Confirmed
                </WorkflowButton>
              </PolicyRow>
            ))}
            {confirmed.map(h => (
              <PolicyRow key={h.id} h={h}>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-status-confirmed-strong">
                  <Check className="size-4" aria-hidden /> Confirmed
                </span>
              </PolicyRow>
            ))}
          </div>
          {saveErr && <p className="text-sm text-status-missing-strong">{saveErr}</p>}
          {allChecked ? (
            <>
              <AddNotesReminder />
              <div>
                <WorkflowButton icon={Check} selected disabled={off} onClick={() => void commitAll()}>
                  {saving ? 'Saving\u2026' : 'All confirmed. Next customer'}
                </WorkflowButton>
              </div>
            </>
          ) : (
          <>
          <div className="flex flex-col gap-2">
            {([
              { id: 'follow-up', label: 'Not yet: I followed up', icon: Clock },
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

          {answer === 'follow-up' && (
            <>
              <AddNotesReminder title={REQUIRED_TITLE}>Who you talked to and what they said.</AddNotesReminder>
              <div>
                <WorkflowButton
                  icon={Check}
                  selected
                  disabled={off || !notes}
                  onClick={() => void thenRecord({ type: 'record-follow-up', note: notes }, { advanceToNext: true })}
                >
                  Record follow-up. Next customer
                </WorkflowButton>
              </div>
            </>
          )}

          {answer === 'correction' && (
            <>
              <AddNotesReminder title={REQUIRED_TITLE}>What the carrier needs.</AddNotesReminder>
              <div>
                <WorkflowButton
                  icon={Check}
                  selected
                  disabled={off || !notes}
                  onClick={() => void thenRecord(
                    { type: 'carrier-correction', note: notes },
                    { onSuccess: () => { setAnswer(null); setChecked(new Set()); onHistoryNoteChange('') } },
                  )}
                >
                  Record correction
                </WorkflowButton>
              </div>
            </>
          )}
          </>
          )}
        </DecisionArea>
      </ActionPanel>
    )
  }

  const order: StepKey[] = ['save', 'email']
  const steps: StepTrailItem[] = order
    .slice(0, order.indexOf(step) + 1)
    .map(k => ({ key: k, label: STEP_LABELS[k], state: k === step ? 'current' : 'done' }))

  return (
    <ActionPanel>
      <WorkPanelHeader
        direction={step === 'save' ? 'Save the signed form' : 'Email the carrier'}
        mentoring="Upload the signed form, then email it to the carrier. Opening the email also downloads the form, so in Outlook it is the first file under Attach File."
      />
      {error}
      <StepTrail steps={steps} onGoTo={k => setViewing(k as StepKey)} />
      {step === 'save' ? (
        <SaveStep
          detail={detail}
          busy={busy}
          onFile={onFile}
          onUploaded={() => {
            setOnFile(true)
            if (!received) {
              act(
                { type: detail.queue === 'waiting-for-form' ? 'form-received' : 'form-returned' },
                undefined,
                { onSuccess: () => setViewing(null) },
              )
            } else {
              setViewing('email')
              void reload()
            }
          }}
          onContinue={() => setViewing('email')}
        />
      ) : (
        <EmailStep
          detailId={detail.id}
          busy={busy}
          onSent={() => act({ type: 'submit-to-carrier', note: notes || undefined }, undefined, { advanceToNext: true })}
        />
      )}
    </ActionPanel>
  )
}

function PolicyRow({ h, children }: { h: Holding; children: React.ReactNode }) {
  const done = h.sa_status === 'confirmed'
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-card p-3">
      <span className="flex items-center gap-2">
        {done
          ? <ShieldCheck className="size-4 text-status-confirmed-strong" aria-hidden />
          : <ShieldAlert className="size-4 text-status-known-strong" aria-hidden />}
        <span className="font-mono text-base text-ink">{h.policy_number}</span>
      </span>
      {children}
    </div>
  )
}

/** Fetch a short-lived link to the saved form: to view it, or to save the file. */
async function savedFormUrl(detailId: string, download: boolean): Promise<string> {
  const res = await fetch(`/api/stewardship/${detailId}/authorization${download ? '?download=1' : ''}`, { cache: 'no-store' })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.data?.url) throw new Error(json.error ?? 'Could not get the saved form.')
  return json.data.url as string
}

/** Step 1: save the signed form to the customer's documents. */
function SaveStep({
  detail, busy, onFile, onUploaded, onContinue,
}: {
  detail: Detail
  busy: boolean
  onFile: boolean
  onUploaded: () => void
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

  async function view() {
    setErr(null)
    try {
      window.open(await savedFormUrl(detail.id, false), '_blank', 'noopener')
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <DecisionArea>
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
        {onFile && (
          <WorkflowButton icon={ExternalLink} selected={false} disabled={busy} onClick={() => void view()}>
            Open saved form
          </WorkflowButton>
        )}
      </div>
      {err && <p className="text-sm text-status-missing-strong">{err}</p>}
      {onFile && (
        <div>
          <WorkflowButton icon={Check} selected disabled={busy} onClick={onContinue}>
            Next: email the carrier
          </WorkflowButton>
        </div>
      )}
    </DecisionArea>
  )
}

/** Step 2: email the signed form to the carrier and say it was sent. */
function EmailStep({ detailId, busy, onSent }: { detailId: string; busy: boolean; onSent: () => void }) {
  const [opened, setOpened] = useState(false)
  const [opening, setOpening] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Save the form to the computer, then open the email, so the file is ready to attach.
  async function openEmail() {
    setErr(null)
    setOpening(true)
    try {
      const url = await savedFormUrl(detailId, true)
      const a = document.createElement('a')
      a.href = url
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setOpening(false)
    }
    openPreparedEmail(CARRIER_EMAIL)
    setOpened(true)
  }

  return (
    <DecisionArea>
      <div>
        <WorkflowButton
          icon={opening ? Loader2 : Mail}
          selected={!opened}
          disabled={busy || opening}
          onClick={() => void openEmail()}
        >
          Open carrier email
        </WorkflowButton>
      </div>
      {err && <p className="text-sm text-status-missing-strong">{err}</p>}
      <AddNotesReminder />
      <div>
        <WorkflowButton icon={Send} selected disabled={busy || !opened} onClick={onSent}>
          Email sent. Next customer
        </WorkflowButton>
      </div>
    </DecisionArea>
  )
}
