'use client'
/**
 * HealthObservationPanel: add NEW information about a person's health, or
 * CORRECT an entry that was typed wrongly. Two different actions, never mixed:
 *
 *   new      "They were 240 lb, now 190." Adds a new dated entry and keeps the
 *            earlier ones, so "has that changed?" can be answered later.
 *   correct  "I typed 240, it is really 260." Edits THAT entry in place and
 *            records who fixed it and when. No new entry is made.
 *
 * It owns the draft, the validation call, and the save request. The questions
 * themselves are HealthFactsFields; the rules are src/lib/discovery/rules.ts.
 */
import { useRef, useState } from 'react'
import { Save } from 'lucide-react'
import {
  blankHealthDraft,
  parseHealthDraft,
  splitHeight,
  validateHealthFacts,
  type FieldError,
  type HealthDraft,
} from '@/lib/discovery/rules'
import type { ObservationSource } from '@/lib/discovery/options'
import type { ObservationRow } from '@/lib/discovery/server'
import { HealthFactsFields } from './HealthFactsFields'
import { PrimaryAction, WorkflowButton } from './primitives'

function draftFromEntry(e: ObservationRow): HealthDraft {
  const h = splitHeight(e.height_in)
  return {
    observed_on: e.observed_on,
    tobacco_status: e.tobacco_status as HealthDraft['tobacco_status'],
    tobacco_last_used: e.tobacco_last_used ?? '',
    health_rating: e.health_rating as HealthDraft['health_rating'],
    height_ft: h.ft,
    height_in: h.in,
    weight_lb: e.weight_lb == null ? '' : String(e.weight_lb),
    notes: e.notes ?? '',
  }
}

function localToday(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function HealthObservationPanel({
  mode,
  customerId,
  source,
  entry,
  onSaved,
  onCancel,
}: {
  mode: 'new' | 'correct'
  customerId: string
  source: ObservationSource
  /** The entry being corrected (mode 'correct'). */
  entry?: ObservationRow
  onSaved: () => void
  onCancel?: () => void
}) {
  const today = localToday()
  const [draft, setDraft] = useState<HealthDraft>(() =>
    mode === 'correct' && entry ? draftFromEntry(entry) : blankHealthDraft(today),
  )
  const [errors, setErrors] = useState<FieldError[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // One id per open panel: a double-click or a retry cannot save twice.
  const requestId = useRef<string>(crypto.randomUUID())

  async function save() {
    setServerError(null)
    const parsed = parseHealthDraft(draft)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      return
    }
    if (parsed.value == null) {
      setErrors([{ field: 'health', message: 'Enter at least one health answer.' }])
      return
    }
    const problems = validateHealthFacts(parsed.value, today)
    if (problems.length > 0) {
      setErrors(problems)
      return
    }
    setErrors([])
    setBusy(true)
    try {
      const res =
        mode === 'correct' && entry
          ? await fetch(`/api/discovery/observations/${entry.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ health: parsed.value }),
            })
          : await fetch('/api/discovery/observations', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                client_request_id: requestId.current,
                customer_id: customerId,
                discovery_id: null,
                source,
                health: parsed.value,
              }),
            })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setServerError(json?.error ?? 'Could not save. Try again.')
        return
      }
      requestId.current = crypto.randomUUID()
      onSaved()
    } catch {
      setServerError('Could not reach the server. Nothing was saved; try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-brand-subtle bg-surface-card p-6">
      <div className="space-y-1">
        <h3 className="text-2xl font-semibold leading-tight tracking-tight text-ink">
          {mode === 'correct' ? 'Correct this entry' : 'Record new information'}
        </h3>
        <p className="text-base text-ink-supporting">
          {mode === 'correct'
            ? 'Use this to fix a mistake. It changes the entry itself.'
            : 'Use this when something has changed. Earlier answers are kept.'}
        </p>
      </div>
      <HealthFactsFields
        value={draft}
        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
        errors={errors}
        showDate
        idPrefix={`obs-${mode}`}
        disabled={busy}
      />
      {serverError && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {serverError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-64 flex-1">
          <PrimaryAction
            icon={Save}
            disabled={busy}
            label={busy ? 'Saving…' : mode === 'correct' ? 'Save correction' : 'Save new information'}
            onClick={() => void save()}
          />
        </div>
        {onCancel && (
          <WorkflowButton disabled={busy} onClick={onCancel}>
            Cancel
          </WorkflowButton>
        )}
      </div>
    </section>
  )
}
