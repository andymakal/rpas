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
  CHILDREN_REASON,
  HEALTH_SINCE_ISSUE_OPTIONS,
  KIND_OPTIONS,
  MORTGAGE_REASON,
  OTHER_PERSON_OPTIONS,
  PRODUCT_INTEREST_OPTIONS,
  YES_NO_UNSURE_OPTIONS,
  type DiscoveryKind,
  type DiscoverySource,
  type OtherPersonRelationship,
} from '@/lib/discovery/options'
import { blankDraft, parseDraft, type DiscoveryDraft, type FieldError } from '@/lib/discovery/rules'
import type { DiscoveryContext, DiscoveryRow, ObservationRow } from '@/lib/discovery/server'
import { Divider } from './Divider'
import { FormSection } from './FormSection'
import { CompactField, HealthFactsFields, compactFieldCls, compactTextCls } from './HealthFactsFields'
import { draftFromEntry } from './HealthObservationPanel'
import { OptionChoice } from './OptionChoice'
import { WorkflowButton } from './primitives'
import { ReasonChecklist } from './ReasonChecklist'
import { SearchSelect } from './SearchSelect'

/** Ages a child can be for the follow-up question. */
const CHILD_AGES = Array.from({ length: 18 }, (_, i) => i)

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
] as const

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

const boolToYn = (b: boolean | null): 'yes' | 'no' | null => (b == null ? null : b ? 'yes' : 'no')
const ynToBool = (v: 'yes' | 'no' | null): boolean | null => (v == null ? null : v === 'yes')

function draftFromRow(row: DiscoveryRow, today: string, linkedHealth: ObservationRow | null): DiscoveryDraft {
  const d = blankDraft(row.kind, today)
  return {
    ...d,
    health: linkedHealth ? draftFromEntry(linkedHealth) : d.health,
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
    children: row.children ? { youngest_child_age: str(row.children.youngest_child_age) } : d.children,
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

export function DiscoveryPanel({
  context,
  mode,
  existing,
  linkedHealth = null,
  source,
  onSaved,
  onCancel,
}: {
  context: DiscoveryContext
  mode: 'new' | 'correct'
  /** The saved discovery being reopened (mode 'correct'). */
  existing?: DiscoveryRow
  /** The health entry that was saved with that discovery, so it reopens filled in. */
  linkedHealth?: ObservationRow | null
  source: DiscoverySource
  onSaved: (discoveryId: string) => void
  onCancel?: () => void
}) {
  const today = localToday()
  const correcting = mode === 'correct' && existing != null
  const [draft, setDraft] = useState<DiscoveryDraft>(() =>
    correcting
      ? draftFromRow(existing, today, linkedHealth)
      : { ...blankDraft(context.suggested_kind, today), reasons: context.suggested_reasons },
  )
  const [errors, setErrors] = useState<FieldError[]>([])
  const [serverError, setServerError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // For someone other than the referred person: how they relate. Known once a discovery was taken for them.
  const covered = context.people.find((p) => p.id === context.customer.id)
  const needsRelationship = covered != null && !covered.is_referred
  const [relationship, setRelationship] = useState<OtherPersonRelationship | null>(
    (covered?.relationship as OtherPersonRelationship | null) ?? null,
  )
  // One id per open panel: a double-click or a retry cannot save twice.
  const requestId = useRef<string>(crypto.randomUUID())
  const healthRequestId = useRef<string>(crypto.randomUUID())

  const err = (field: string) => errors.find((e) => e.field === field)?.message ?? null
  const set = (patch: Partial<DiscoveryDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const is1035 = draft.kind === 'policy_review_1035'
  const wantsMortgage = draft.reasons.includes(MORTGAGE_REASON)
  const wantsChildren = draft.reasons.includes(CHILDREN_REASON)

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
    if (!correcting && needsRelationship && !relationship) {
      setServerError('Pick how this person relates to the referred person.')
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
              covered_customer_id: needsRelationship ? context.customer.id : null,
              relationship_to_referred: needsRelationship ? relationship : null,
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
    <section className="space-y-3 rounded-2xl border border-brand-subtle bg-surface-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <h3 className="text-xl font-semibold leading-tight tracking-tight text-ink">Discovery</h3>
        {!correcting && (
          <OptionChoice
            options={KIND_OPTIONS}
            value={draft.kind}
            onChange={(next) => next && changeKind(next)}
            disabled={busy}
          />
        )}
      </div>

      {!correcting && needsRelationship && !covered?.relationship && (
        <OptionChoice
          inline
          question="Their relationship to the referred person"
          options={OTHER_PERSON_OPTIONS}
          value={relationship}
          onChange={setRelationship}
          disabled={busy}
        />
      )}

      <Divider />
      <FormSection title="Why">
        <ReasonChecklist
          question="What brings them to us?"
          reasons={context.reasons.map((r) => ({ code: r.code, label: r.label, group: r.display_group }))}
          value={draft.reasons}
          onChange={(reasons) => set({ reasons })}
          disabled={busy}
        />
        {err('reasons') && (
          <p role="alert" className="text-base font-semibold text-status-missing-strong">
            {err('reasons')}
          </p>
        )}
        {(wantsMortgage || wantsChildren) && (
          <div className="space-y-1.5 rounded-lg bg-brand-subtle p-2.5">
            {wantsMortgage && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="w-24 text-base font-semibold text-ink-heading">Mortgage</span>
                <CompactField inline label="Balance $" htmlFor="disc-mtg-balance" error={err('mortgage_balance')}>
                  <input
                    id="disc-mtg-balance"
                    inputMode="decimal"
                    value={draft.mortgage.mortgage_balance}
                    disabled={busy}
                    onChange={(e) => set({ mortgage: { ...draft.mortgage, mortgage_balance: e.target.value } })}
                    className={`${compactFieldCls} w-28`}
                  />
                </CompactField>
                <CompactField inline label="Years left" htmlFor="disc-mtg-years" error={err('years_remaining')}>
                  <input
                    id="disc-mtg-years"
                    inputMode="numeric"
                    value={draft.mortgage.years_remaining}
                    disabled={busy}
                    onChange={(e) => set({ mortgage: { ...draft.mortgage, years_remaining: e.target.value } })}
                    className={`${compactFieldCls} w-16`}
                  />
                </CompactField>
                <CompactField inline label="Closing" htmlFor="disc-mtg-closing" error={err('closing_date')}>
                  <input
                    id="disc-mtg-closing"
                    type="date"
                    value={draft.mortgage.closing_date}
                    disabled={busy}
                    onChange={(e) => set({ mortgage: { ...draft.mortgage, closing_date: e.target.value } })}
                    className={`${compactFieldCls} w-40`}
                  />
                </CompactField>
                <OptionChoice
                  inline
                  question="Lender required"
                  options={YES_NO}
                  value={boolToYn(draft.mortgage.lender_required)}
                  onChange={(next) => set({ mortgage: { ...draft.mortgage, lender_required: ynToBool(next) } })}
                  disabled={busy}
                />
              </div>
            )}
            {wantsChildren && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="w-24 text-base font-semibold text-ink-heading">Children</span>
                <CompactField inline label="Youngest child's age" htmlFor="disc-child-age" error={err('youngest_child_age')}>
                  <select
                    id="disc-child-age"
                    value={draft.children.youngest_child_age}
                    disabled={busy}
                    onChange={(e) => set({ children: { youngest_child_age: e.target.value } })}
                    className={`${compactFieldCls} w-20`}
                  >
                    <option value="">-</option>
                    {CHILD_AGES.map((n) => (
                      <option key={n} value={String(n)}>
                        {n}
                      </option>
                    ))}
                  </select>
                </CompactField>
              </div>
            )}
          </div>
        )}
        <CompactField inline label="In their words" htmlFor="disc-own-words" error={err('in_own_words')} className="flex-nowrap">
          <textarea
            id="disc-own-words"
            rows={1}
            value={draft.in_own_words}
            disabled={busy}
            onChange={(e) => set({ in_own_words: e.target.value })}
            className={`${compactTextCls} flex-1`}
          />
        </CompactField>
      </FormSection>

      <Divider />
      <FormSection title="Coverage">
        <div className="space-y-1 rounded-lg border border-surface-border p-2.5">
          <p className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">Coverage today</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <OptionChoice
              inline
              question="Employer"
              options={YES_NO_UNSURE_OPTIONS}
              value={draft.has_employer_coverage}
              onChange={(v) => set({ has_employer_coverage: v })}
              disabled={busy}
            />
            <OptionChoice
              inline
              question="Policy they own"
              options={YES_NO_UNSURE_OPTIONS}
              value={draft.has_individual_coverage}
              onChange={(v) => set({ has_individual_coverage: v })}
              disabled={busy}
            />
          </div>
        </div>
        {!is1035 && (
          <div className="space-y-1.5 rounded-lg border border-surface-border p-2.5">
            <p className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">What they have in mind</p>
            <OptionChoice
              inline
              question="Product"
              options={PRODUCT_INTEREST_OPTIONS}
              value={draft.product_interest}
              onChange={(v) => set({ product_interest: v })}
              disabled={busy}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <CompactField inline label="Coverage $" htmlFor="disc-amount" error={err('coverage_amount_requested')}>
                <input
                  id="disc-amount"
                  inputMode="decimal"
                  value={draft.coverage_amount_requested}
                  disabled={busy}
                  onChange={(e) => set({ coverage_amount_requested: e.target.value })}
                  className={`${compactFieldCls} w-28`}
                />
              </CompactField>
              <CompactField inline label="Years" htmlFor="disc-years" error={err('term_years_requested')}>
                <input
                  id="disc-years"
                  inputMode="numeric"
                  value={draft.term_years_requested}
                  disabled={busy}
                  onChange={(e) => set({ term_years_requested: e.target.value })}
                  className={`${compactFieldCls} w-16`}
                />
              </CompactField>
              <CompactField inline label="Budget $/mo" htmlFor="disc-budget" error={err('monthly_budget')}>
                <input
                  id="disc-budget"
                  inputMode="decimal"
                  value={draft.monthly_budget}
                  disabled={busy}
                  onChange={(e) => set({ monthly_budget: e.target.value })}
                  className={`${compactFieldCls} w-24`}
                />
              </CompactField>
            </div>
          </div>
        )}
        {is1035 && (
          <div className="space-y-2 rounded-lg border border-surface-border p-2.5">
            <p className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">The policy</p>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
              {myPolicies.length > 0 ? (
                <div className="w-72">
                  <SearchSelect
                    id="disc-policy"
                    label="Policy"
                    options={myPolicies.map((p) => ({
                      value: p.id,
                      label: p.label,
                      detail: p.issue_date ? `Issued ${usDate(p.issue_date)}` : undefined,
                    }))}
                    value={draft.review_1035.policy_id}
                    onSelect={(id) => set({ review_1035: { ...draft.review_1035, policy_id: id } })}
                    placeholder="Pick the policy"
                    disabled={busy}
                  />
                </div>
              ) : (
                <p className="text-base text-ink-supporting">No policy on file for this person.</p>
              )}
              {policy && (
                <p className="pb-2 text-base font-semibold text-ink">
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
            </div>
            <CompactField inline label="Why now" htmlFor="disc-why" error={err('why_reviewing')} className="flex-nowrap">
              <input
                id="disc-why"
                value={draft.review_1035.why_reviewing}
                disabled={busy}
                onChange={(e) => set({ review_1035: { ...draft.review_1035, why_reviewing: e.target.value } })}
                className={`${compactFieldCls} flex-1`}
              />
            </CompactField>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <OptionChoice
                inline
                question="Policy loans"
                options={YES_NO_UNSURE_OPTIONS}
                value={draft.review_1035.has_policy_loans}
                onChange={(v) => set({ review_1035: { ...draft.review_1035, has_policy_loans: v } })}
                disabled={busy}
              />
              <OptionChoice
                inline
                question="Tobacco changed"
                options={YES_NO_UNSURE_OPTIONS}
                value={draft.review_1035.tobacco_changed_since_issue}
                onChange={(v) => set({ review_1035: { ...draft.review_1035, tobacco_changed_since_issue: v } })}
                disabled={busy}
              />
            </div>
            <OptionChoice
              inline
              question="Health since issue"
              options={HEALTH_SINCE_ISSUE_OPTIONS}
              value={draft.review_1035.health_since_issue}
              onChange={(v) => set({ review_1035: { ...draft.review_1035, health_since_issue: v } })}
              disabled={busy}
            />
          </div>
        )}
      </FormSection>

      <Divider />
      <FormSection title="Health">
        <HealthFactsFields
          value={draft.health}
          onChange={(patch) => setDraft((d) => ({ ...d, health: { ...d.health, ...patch } }))}
          errors={errors}
          idPrefix="disc-health"
          disabled={busy}
        />
      </FormSection>

      <Divider />
      <FormSection title="Notes">
        <textarea
          id="disc-notes"
          aria-label="Other notes"
          rows={1}
          value={draft.notes}
          disabled={busy}
          onChange={(e) => set({ notes: e.target.value })}
          className={compactTextCls}
        />
        {err('notes') && (
          <p role="alert" className="text-base font-semibold text-status-missing-strong">
            {err('notes')}
          </p>
        )}
      </FormSection>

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
        <WorkflowButton icon={Save} selected disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : correcting ? 'Save changes' : 'Save discovery'}
        </WorkflowButton>
        {onCancel && (
          <WorkflowButton disabled={busy} onClick={onCancel}>
            Cancel
          </WorkflowButton>
        )}
      </div>
    </section>
  )
}
