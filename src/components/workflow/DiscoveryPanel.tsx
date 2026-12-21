'use client'
/**
 * DiscoveryPanel: light discovery. A short, structured record of what the
 * customer wants and a general health picture, taken by whoever is routing the
 * referral so the person who does the analysis starts informed. It records what
 * the customer said; it never advises.
 *
 *   mode 'new'      records a discovery (and its health answers) for a referral.
 *   mode 'correct'  fixes a discovery that was typed wrongly: edits it in place
 *                   and stamps who and when. Health answers are corrected as
 *                   health entries (HealthObservationPanel), and the kind is fixed.
 *
 * It owns the draft, the validation call and the save request; the rules are in
 * src/lib/discovery/rules.ts and the data in src/lib/discovery/server.ts. The
 * host supplies the loaded context and decides what happens after a save.
 */
import { useRef, useState } from 'react'
import { Save } from 'lucide-react'
import {
  KIND_OPTIONS,
  MORTGAGE_REASON,
  PRODUCT_INTEREST_OPTIONS,
  HEALTH_SINCE_ISSUE_OPTIONS,
  YES_NO_UNSURE_OPTIONS,
  type DiscoveryKind,
  type DiscoverySource,
} from '@/lib/discovery/options'
import {
  blankDraft,
  parseDraft,
  type DiscoveryDraft,
  type FieldError,
} from '@/lib/discovery/rules'
import type { DiscoveryContext, DiscoveryRow } from '@/lib/discovery/server'
import { cn } from '@/lib/utils'
import { BinaryChoice } from './BinaryChoice'
import { Divider } from './Divider'
import { HealthFactsFields } from './HealthFactsFields'
import { OptionChoice } from './OptionChoice'
import { PrimaryAction, WorkflowButton } from './primitives'
import { QuestionPrompt } from './QuestionPrompt'
import { ReasonChecklist } from './ReasonChecklist'
import { SearchSelect } from './SearchSelect'

const fieldCls =
  'w-full rounded-lg border border-surface-border-strong bg-surface-card px-3 py-2 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40'

function localToday(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 2026-12-21 -> 12/21/2026 without any time-zone conversion. */
function usDate(iso: string | null): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [y, m, d] = iso.split('-')
  return `${m}/${d}/${y}`
}

function money(n: number | null): string | null {
  return n == null ? null : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

function str(n: number | null | undefined): string {
  return n == null ? '' : String(n)
}

function draftFromRow(row: DiscoveryRow, today: string): DiscoveryDraft {
  const d = blankDraft(row.kind, today)
  return {
    ...d,
    product_interest: row.product_interest as DiscoveryDraft['product_interest'],
    reasons: row.reasons,
    in_own_words: row.in_own_words ?? '',
    has_employer_coverage: row.has_employer_coverage as DiscoveryDraft['has_employer_coverage'],
    has_individual_coverage: row.has_individual_coverage as DiscoveryDraft['has_individual_coverage'],
    working_with_other_advisor: row.working_with_other_advisor,
    deadline_date: row.deadline_date ?? '',
    deadline_note: row.deadline_note ?? '',
    coverage_amount_requested: str(row.coverage_amount_requested),
    monthly_budget: str(row.monthly_budget),
    term_years_requested: str(row.term_years_requested),
    notes: row.notes ?? '',
    mortgage: row.mortgage
      ? {
          mortgage_balance: str(row.mortgage.mortgage_balance),
          years_remaining: str(row.mortgage.years_remaining),
          closing_date: row.mortgage.closing_date ?? '',
          lender_required: row.mortgage.lender_required,
        }
      : d.mortgage,
    review_1035: row.review_1035
      ? {
          policy_id: row.review_1035.policy_id,
          why_reviewing: row.review_1035.why_reviewing ?? '',
          has_policy_loans: row.review_1035.has_policy_loans as DiscoveryDraft['review_1035']['has_policy_loans'],
          health_since_issue: row.review_1035.health_since_issue as DiscoveryDraft['review_1035']['health_since_issue'],
          tobacco_changed_since_issue: row.review_1035
            .tobacco_changed_since_issue as DiscoveryDraft['review_1035']['tobacco_changed_since_issue'],
        }
      : d.review_1035,
  }
}

function Field({
  label,
  htmlFor,
  error,
  children,
  className,
}: {
  label: string
  htmlFor: string
  error?: string | null
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('space-y-1', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold uppercase tracking-wide text-ink-supporting">
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {error}
        </p>
      )}
    </div>
  )
}

export function DiscoveryPanel({
  context,
  mode,
  existing,
  source,
  onSaved,
  onCancel,
}: {
  context: DiscoveryContext
  mode: 'new' | 'correct'
  /** The discovery being corrected (mode 'correct'). */
  existing?: DiscoveryRow
  source: DiscoverySource
  onSaved: (discoveryId: string) => void
  onCancel?: () => void
}) {
  const today = localToday()
  const correcting = mode === 'correct' && existing != null
  const [draft, setDraft] = useState<DiscoveryDraft>(() =>
    correcting
      ? draftFromRow(existing, today)
      : { ...blankDraft(context.suggested_kind, today), reasons: context.suggested_reasons },
  )
  const [errors, setErrors] = useState<FieldError[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // One id per open panel: a double-click or a retry cannot save twice.
  const requestId = useRef<string>(crypto.randomUUID())
  const healthRequestId = useRef<string>(crypto.randomUUID())

  const err = (field: string) => errors.find((e) => e.field === field)?.message ?? null
  const set = (patch: Partial<DiscoveryDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const is1035 = draft.kind === 'policy_review_1035'
  const wantsMortgage = draft.reasons.includes(MORTGAGE_REASON)

  const myPolicies = context.policies.filter((p) => p.insured_matches)
  const policy = myPolicies.find((p) => p.id === draft.review_1035.policy_id) ?? null

  function changeKind(kind: DiscoveryKind) {
    // A different kind starts that kind's questions clean.
    setDraft((d) => ({ ...blankDraft(kind, today), reasons: d.reasons, in_own_words: d.in_own_words, health: d.health }))
  }

  async function save() {
    setServerError(null)
    const parsed = parseDraft(draft, today)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      return
    }
    setErrors([])
    setBusy(true)
    try {
      const res = correcting
        ? await fetch(`/api/discovery/${existing.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(parsed.payload),
          })
        : await fetch('/api/discovery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...parsed.payload,
              client_request_id: requestId.current,
              health_request_id: healthRequestId.current,
              case_id: context.case.id,
              source,
            }),
          })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setServerError(json?.error ?? 'Could not save. Try again.')
        return
      }
      requestId.current = crypto.randomUUID()
      healthRequestId.current = crypto.randomUUID()
      onSaved((json?.data?.id as string | undefined) ?? existing?.id ?? '')
    } catch {
      setServerError('Could not reach the server. Nothing was saved; try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-6 rounded-2xl border border-brand-subtle bg-surface-card p-6">
      <div className="space-y-1">
        <h3 className="text-2xl font-semibold leading-tight tracking-tight text-ink">
          {correcting ? 'Correct this discovery' : 'Discovery'}
        </h3>
        {correcting && (
          <p className="text-base text-ink-supporting">Use this to fix a mistake. It changes the entry itself.</p>
        )}
      </div>

      {!correcting && (
        <OptionChoice
          question="What is this about?"
          options={KIND_OPTIONS}
          value={draft.kind}
          onChange={(next) => next && changeKind(next)}
          disabled={busy}
        />
      )}

      <ReasonChecklist
        question="What made them look into this?"
        reasons={context.reasons}
        value={draft.reasons}
        onChange={(reasons) => set({ reasons })}
        disabled={busy}
      />
      {err('reasons') && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {err('reasons')}
        </p>
      )}
      <Field label="In their own words" htmlFor="disc-own-words" error={err('in_own_words')}>
        <textarea
          id="disc-own-words"
          rows={2}
          value={draft.in_own_words}
          disabled={busy}
          onChange={(e) => set({ in_own_words: e.target.value })}
          placeholder="What they said, as they said it."
          className={fieldCls}
        />
      </Field>

      {wantsMortgage && (
        <>
          <Divider />
          <div className="space-y-4">
            <QuestionPrompt>About the mortgage</QuestionPrompt>
            <div className="flex flex-wrap items-start gap-3">
              <Field label="Balance ($)" htmlFor="disc-mtg-balance" error={err('mortgage_balance')} className="w-40">
                <input
                  id="disc-mtg-balance"
                  inputMode="decimal"
                  value={draft.mortgage.mortgage_balance}
                  disabled={busy}
                  onChange={(e) => set({ mortgage: { ...draft.mortgage, mortgage_balance: e.target.value } })}
                  className={fieldCls}
                />
              </Field>
              <Field label="Years left" htmlFor="disc-mtg-years" error={err('years_remaining')} className="w-28">
                <input
                  id="disc-mtg-years"
                  inputMode="numeric"
                  value={draft.mortgage.years_remaining}
                  disabled={busy}
                  onChange={(e) => set({ mortgage: { ...draft.mortgage, years_remaining: e.target.value } })}
                  className={fieldCls}
                />
              </Field>
              <Field label="Closing date" htmlFor="disc-mtg-closing" error={err('closing_date')} className="w-48">
                <input
                  id="disc-mtg-closing"
                  type="date"
                  value={draft.mortgage.closing_date}
                  disabled={busy}
                  onChange={(e) => set({ mortgage: { ...draft.mortgage, closing_date: e.target.value } })}
                  className={fieldCls}
                />
              </Field>
            </div>
            <BinaryChoice
              question="Did the lender require it?"
              options={[
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ]}
              value={draft.mortgage.lender_required == null ? null : draft.mortgage.lender_required ? 'yes' : 'no'}
              onChange={(next) =>
                set({ mortgage: { ...draft.mortgage, lender_required: next == null ? null : next === 'yes' } })
              }
              disabled={busy}
            />
          </div>
        </>
      )}

      <Divider />
      <div className="space-y-4">
        <QuestionPrompt>Coverage they have today</QuestionPrompt>
        <OptionChoice
          question="Through an employer"
          options={YES_NO_UNSURE_OPTIONS}
          value={draft.has_employer_coverage}
          onChange={(v) => set({ has_employer_coverage: v })}
          disabled={busy}
        />
        <OptionChoice
          question="A policy they own"
          options={YES_NO_UNSURE_OPTIONS}
          value={draft.has_individual_coverage}
          onChange={(v) => set({ has_individual_coverage: v })}
          disabled={busy}
        />
      </div>

      {is1035 && (
        <>
          <Divider />
          <div className="space-y-4">
            <QuestionPrompt>About the policy</QuestionPrompt>
            {myPolicies.length > 0 ? (
              <SearchSelect
                id="disc-policy"
                label="Which policy"
                options={myPolicies.map((p) => ({
                  value: p.id,
                  label: p.label,
                  detail: p.issue_date ? `Issued ${usDate(p.issue_date)}` : undefined,
                }))}
                value={draft.review_1035.policy_id}
                onSelect={(id) => set({ review_1035: { ...draft.review_1035, policy_id: id } })}
                placeholder="Pick the policy, if they know which"
                disabled={busy}
              />
            ) : (
              <p className="text-base text-ink-supporting">No policy on file for this person.</p>
            )}
            {policy && (
              <p className="text-lg font-semibold text-ink">
                {[
                  policy.issue_date ? `Issued ${usDate(policy.issue_date)}` : null,
                  policy.cash_value_amount != null
                    ? `Cash value ${money(policy.cash_value_amount)}${policy.cash_value_as_of ? ` as of ${usDate(policy.cash_value_as_of)}` : ''}`
                    : null,
                  context.customer.age != null ? `Age ${context.customer.age}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <Field label="Why are they looking at it now" htmlFor="disc-why" error={err('why_reviewing')}>
              <textarea
                id="disc-why"
                rows={2}
                value={draft.review_1035.why_reviewing}
                disabled={busy}
                onChange={(e) => set({ review_1035: { ...draft.review_1035, why_reviewing: e.target.value } })}
                placeholder="A premium increase, a statement, an agent who left, a life change."
                className={fieldCls}
              />
            </Field>
            <OptionChoice
              question="Any loans against it"
              options={YES_NO_UNSURE_OPTIONS}
              value={draft.review_1035.has_policy_loans}
              onChange={(v) => set({ review_1035: { ...draft.review_1035, has_policy_loans: v } })}
              disabled={busy}
            />
            <OptionChoice
              question="Their health compared with when it was issued"
              options={HEALTH_SINCE_ISSUE_OPTIONS}
              value={draft.review_1035.health_since_issue}
              onChange={(v) => set({ review_1035: { ...draft.review_1035, health_since_issue: v } })}
              disabled={busy}
            />
            <OptionChoice
              question="Has their tobacco use changed since it was issued"
              options={YES_NO_UNSURE_OPTIONS}
              value={draft.review_1035.tobacco_changed_since_issue}
              onChange={(v) => set({ review_1035: { ...draft.review_1035, tobacco_changed_since_issue: v } })}
              disabled={busy}
            />
          </div>
        </>
      )}

      {!is1035 && (
        <>
          <Divider />
          <div className="space-y-4">
            <OptionChoice
              question="Term or permanent"
              options={PRODUCT_INTEREST_OPTIONS}
              value={draft.product_interest}
              onChange={(v) => set({ product_interest: v })}
              disabled={busy}
            />
            <div className="space-y-2">
              <QuestionPrompt>If they have a number in mind</QuestionPrompt>
              <div className="flex flex-wrap items-start gap-3">
                <Field label="Coverage ($)" htmlFor="disc-amount" error={err('coverage_amount_requested')} className="w-44">
                  <input
                    id="disc-amount"
                    inputMode="decimal"
                    value={draft.coverage_amount_requested}
                    disabled={busy}
                    onChange={(e) => set({ coverage_amount_requested: e.target.value })}
                    className={fieldCls}
                  />
                </Field>
                <Field label="Years" htmlFor="disc-years" error={err('term_years_requested')} className="w-28">
                  <input
                    id="disc-years"
                    inputMode="numeric"
                    value={draft.term_years_requested}
                    disabled={busy}
                    onChange={(e) => set({ term_years_requested: e.target.value })}
                    className={fieldCls}
                  />
                </Field>
                <Field label="Monthly budget ($)" htmlFor="disc-budget" error={err('monthly_budget')} className="w-44">
                  <input
                    id="disc-budget"
                    inputMode="decimal"
                    value={draft.monthly_budget}
                    disabled={busy}
                    onChange={(e) => set({ monthly_budget: e.target.value })}
                    className={fieldCls}
                  />
                </Field>
              </div>
            </div>
          </div>
        </>
      )}

      {!correcting && (
        <>
          <Divider />
          <HealthFactsFields
            value={draft.health}
            onChange={(patch) => setDraft((d) => ({ ...d, health: { ...d.health, ...patch } }))}
            errors={errors}
            idPrefix="disc-health"
            disabled={busy}
          />
        </>
      )}

      <Divider />
      <div className="space-y-4">
        <QuestionPrompt>Timing</QuestionPrompt>
        <div className="flex flex-wrap items-start gap-3">
          <Field label="Deadline" htmlFor="disc-deadline" error={err('deadline_date')} className="w-48">
            <input
              id="disc-deadline"
              type="date"
              value={draft.deadline_date}
              disabled={busy}
              onChange={(e) => set({ deadline_date: e.target.value })}
              className={fieldCls}
            />
          </Field>
          <Field label="What it is for" htmlFor="disc-deadline-note" className="min-w-64 flex-1">
            <input
              id="disc-deadline-note"
              value={draft.deadline_note}
              disabled={busy}
              onChange={(e) => set({ deadline_note: e.target.value })}
              placeholder="Closing on a house, a policy about to lapse"
              className={fieldCls}
            />
          </Field>
        </div>
        <BinaryChoice
          question="Already working with another agent or advisor?"
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
          value={draft.working_with_other_advisor == null ? null : draft.working_with_other_advisor ? 'yes' : 'no'}
          onChange={(next) => set({ working_with_other_advisor: next == null ? null : next === 'yes' })}
          disabled={busy}
        />
      </div>

      <Field label="Anything else they told you" htmlFor="disc-notes" error={err('notes')}>
        <textarea
          id="disc-notes"
          rows={3}
          value={draft.notes}
          disabled={busy}
          onChange={(e) => set({ notes: e.target.value })}
          className={fieldCls}
        />
      </Field>

      {serverError && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {serverError}
        </p>
      )}
      {errors.length > 0 && !serverError && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          Check the answers marked above.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-64 flex-1">
          <PrimaryAction
            icon={Save}
            disabled={busy}
            label={busy ? 'Saving…' : correcting ? 'Save correction' : 'Save discovery'}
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
