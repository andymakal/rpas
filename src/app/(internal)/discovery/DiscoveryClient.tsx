'use client'
/**
 * Discovery host: pick a referral, see what is already known at a glance, record
 * a discovery, add new information, or correct an entry. It owns the data
 * wiring only (load the context, reload after a save); the panel owns what the
 * operator answers and the rules own what is valid.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import {
  ContextLabel,
  CoveredPersonPicker,
  DiscoveryGlance,
  DiscoveryPanel,
  HealthObservationPanel,
  SearchSelect,
  WorkflowButton,
  type GlanceItem,
} from '@/components/workflow'
import {
  KIND_OPTIONS,
  HEALTH_SINCE_ISSUE_OPTIONS,
  PRODUCT_INTEREST_OPTIONS,
  YES_NO_UNSURE_OPTIONS,
  labelOf,
  type OtherPersonRelationship,
  type TobaccoStatus,
} from '@/lib/discovery/options'
import {
  changeText,
  formatHeight,
  healthText,
  tobaccoChange,
  tobaccoText,
  type TobaccoPoint,
} from '@/lib/discovery/rules'
import type { DiscoveryContext, DiscoveryRow, ObservationRow } from '@/lib/discovery/server'

export interface ReferralOption {
  value: string
  label: string
  detail: string
}

/** The form is open by default; the health panels replace it until they are saved or cancelled. */
type View =
  | { kind: 'discovery'; row: DiscoveryRow | null; key: number }
  | { kind: 'new-info' }
  | { kind: 'correct-entry'; row: ObservationRow }

function usDate(iso: string | null): string {
  if (!iso) return ''
  const day = iso.slice(0, 10)
  const [y, m, d] = day.split('-')
  return `${m}/${d}/${y}`
}

function money(n: number | null): string | null {
  return n == null ? null : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

function glanceItems(ctx: DiscoveryContext): GlanceItem[] {
  const cur = ctx.current
  const history: TobaccoPoint[] = ctx.observations.map((o) => ({
    tobacco_status: o.tobacco_status as TobaccoStatus | null,
    observed_on: o.observed_on,
    recorded_at: o.recorded_at,
  }))
  const change = tobaccoChange(history)

  if (!cur && ctx.legacy) {
    const l = ctx.legacy
    const build = [formatHeight(l.height_in), l.weight_lb != null ? `${l.weight_lb} lb` : null].filter(Boolean).join(', ')
    return [
      {
        label: 'Smoker?',
        value: tobaccoText((l.tobacco_status as TobaccoStatus | null) ?? null, null),
        detail: l.tobacco_status ? 'older record' : null,
        missing: !l.tobacco_status,
      },
      { label: 'Changed?', value: 'No earlier answer', missing: true },
      { label: 'Health', value: 'Not asked yet', missing: true },
      { label: 'Build', value: build || 'Not asked yet', detail: build ? 'older record' : null, missing: !build },
    ]
  }

  const build = [formatHeight(cur?.height_in ?? null), cur?.weight_lb != null ? `${cur.weight_lb} lb` : null]
    .filter(Boolean)
    .join(', ')
  return [
    {
      label: 'Smoker?',
      value: tobaccoText(cur?.tobacco_status ?? null, cur?.tobacco_last_used ?? null),
      detail: cur?.tobacco_reported_on ? `${usDate(cur.tobacco_reported_on)}` : null,
      missing: !cur?.tobacco_status,
    },
    {
      label: 'Changed?',
      value: changeText(change),
      missing: change.state === 'unknown',
    },
    {
      label: 'Health',
      value: healthText(cur?.health_rating ?? null),
      detail: cur?.health_rating_reported_on ? `${usDate(cur.health_rating_reported_on)}` : null,
      missing: !cur?.health_rating,
    },
    {
      label: 'Build',
      value: build || 'Not asked yet',
      detail: cur?.weight_reported_on ? `${usDate(cur.weight_reported_on)}` : null,
      missing: !build,
    },
  ]
}

/** The health entry saved WITH a discovery: the earliest one pointing at it. */
function linkedHealthFor(ctx: DiscoveryContext, discoveryId: string): ObservationRow | null {
  const mine = ctx.observations.filter((o) => o.discovery_id === discoveryId)
  if (mine.length === 0) return null
  return mine.reduce((a, b) => (a.recorded_at <= b.recorded_at ? a : b))
}

function observationLine(o: ObservationRow): string {
  const parts = [
    o.tobacco_status ? tobaccoText(o.tobacco_status as TobaccoStatus, o.tobacco_last_used) : null,
    o.health_rating ? `Health ${healthText(o.health_rating as never).toLowerCase()}` : null,
    o.height_in != null ? formatHeight(o.height_in) : null,
    o.weight_lb != null ? `${o.weight_lb} lb` : null,
    o.notes,
  ].filter(Boolean)
  return parts.join(' · ')
}

export function DiscoveryClient({
  referrals,
  loadError,
  initialCaseId,
}: {
  referrals: ReferralOption[]
  loadError: string | null
  initialCaseId: string | null
}) {
  const [caseId, setCaseId] = useState<string | null>(initialCaseId)
  const [loadedCtx, setCtx] = useState<DiscoveryContext | null>(null)
  // The person the discovery is about; null means the referred person.
  const [personId, setPersonId] = useState<string | null>(null)
  // A person just added has no discovery yet, so their relationship is remembered here until one is saved.
  const [addedRelationship, setAddedRelationship] = useState<Record<string, OtherPersonRelationship>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>({ kind: 'discovery', row: null, key: 0 })
  const [saved, setSaved] = useState(false)

  const load = useCallback(async (id: string, focusDiscoveryId?: string | null, person?: string | null) => {
    setLoading(true)
    setError(null)
    try {
      const who = person ? `&customer_id=${encodeURIComponent(person)}` : ''
      const res = await fetch(`/api/discovery?case_id=${encodeURIComponent(id)}${who}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setError(json?.error ?? 'Could not load this referral.')
        setCtx(null)
        return
      }
      const data = json.data as DiscoveryContext
      setCtx(data)
      // The form opens by itself: the saved discovery if there is one, else a blank one.
      const row = data.discoveries.find((d) => d.id === focusDiscoveryId) ?? data.discoveries[0] ?? null
      setView((v) => ({ kind: 'discovery', row, key: (v.kind === 'discovery' ? v.key : 0) + 1 }))
    } catch {
      setError('Could not reach the server to load this referral.')
      setCtx(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (caseId) void load(caseId)
  }, [caseId, load])

  const ctx = useMemo<DiscoveryContext | null>(
    () =>
      loadedCtx && {
        ...loadedCtx,
        people: loadedCtx.people.map((p) => ({ ...p, relationship: p.relationship ?? addedRelationship[p.id] ?? null })),
      },
    [loadedCtx, addedRelationship],
  )

  const reasonLabel = useMemo(() => new Map((ctx?.reasons ?? []).map((r) => [r.code, r.label])), [ctx])

  function pick(id: string) {
    setCtx(null)
    setSaved(false)
    setPersonId(null)
    setAddedRelationship({})
    setCaseId(id)
  }

  function pickPerson(id: string, relationship?: OtherPersonRelationship) {
    if (!caseId || !ctx) return
    if (relationship) setAddedRelationship((m) => ({ ...m, [id]: relationship }))
    const next = id === ctx.case.customer_id ? null : id
    setPersonId(next)
    void load(caseId, null, next)
  }

  /** Back to the discovery form (the saved one if there is one). */
  function backToForm() {
    if (!ctx) return
    setView((v) => ({
      kind: 'discovery',
      row: ctx.discoveries[0] ?? null,
      key: (v.kind === 'discovery' ? v.key : 0) + 1,
    }))
  }

  async function afterSave(discoveryId?: string | null) {
    if (!caseId) return
    await load(caseId, discoveryId ?? ctx?.discoveries[0]?.id ?? null, personId)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 4000)
  }

  return (
    <div className="space-y-3 font-workflow">
      {loadError && <p className="text-base font-semibold text-status-missing-strong">{loadError}</p>}

      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="w-64 shrink-0">
          <SearchSelect
            id="discovery-referral"
            label="Referral"
            options={referrals}
            value={caseId}
            onSelect={pick}
            placeholder="Search by customer name"
            emptyText="No open referral matches."
          />
        </div>
        {ctx && (
          <>
            <div className="shrink-0 pb-0.5">
              <h2 className="text-xl font-semibold leading-tight text-ink">
                {ctx.customer.first_name} {ctx.customer.last_name}
              </h2>
              <p className="text-base text-ink-secondary">
                {ctx.customer.age != null ? `Age ${ctx.customer.age}` : 'Age unknown'}
              </p>
            </div>
            <DiscoveryGlance items={glanceItems(ctx)} />
          </>
        )}
      </div>

      {loading && !ctx && <p className="text-base text-ink-supporting">Loading…</p>}
      {error && <p className="text-base font-semibold text-status-missing-strong">{error}</p>}

      {ctx && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
          <div className="space-y-2">
            <CoveredPersonPicker
              caseId={ctx.case.id}
              people={ctx.people}
              selectedId={ctx.customer.id}
              onSelect={pickPerson}
              disabled={loading}
            />
            {saved && (
              <p role="status" className="flex items-center gap-1.5 text-base font-semibold text-brand-hover">
                <Check className="size-4" aria-hidden /> Saved
              </p>
            )}
            {view.kind === 'discovery' && (
              <DiscoveryPanel
                key={`${view.row?.id ?? 'new'}-${view.key}`}
                context={ctx}
                mode={view.row ? 'correct' : 'new'}
                existing={view.row ?? undefined}
                linkedHealth={view.row ? linkedHealthFor(ctx, view.row.id) : null}
                source="triage_call"
                onSaved={(id) => void afterSave(id)}
              />
            )}
            {view.kind === 'new-info' && (
              <HealthObservationPanel
                mode="new"
                customerId={ctx.customer.id}
                source="triage_call"
                onSaved={() => void afterSave()}
                onCancel={backToForm}
              />
            )}
            {view.kind === 'correct-entry' && (
              <HealthObservationPanel
                mode="correct"
                customerId={ctx.customer.id}
                source="triage_call"
                entry={view.row}
                onSaved={() => void afterSave()}
                onCancel={backToForm}
              />
            )}
          </div>

          <div className="space-y-4">
            {ctx.case.referral_notes && (
              <section className="space-y-1.5">
                <ContextLabel>What the referral says</ContextLabel>
                <p className="whitespace-pre-line rounded-lg border border-surface-border bg-surface-card p-3 text-base text-ink-secondary">
                  {ctx.case.referral_notes}
                </p>
              </section>
            )}

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <ContextLabel>Discoveries ({ctx.discoveries.length})</ContextLabel>
                {ctx.discoveries.length > 0 && (
                  <WorkflowButton
                    size="sm"
                    icon={Plus}
                    onClick={() => setView((v) => ({ kind: 'discovery', row: null, key: (v.kind === 'discovery' ? v.key : 0) + 1 }))}
                  >
                    Another
                  </WorkflowButton>
                )}
              </div>
              {ctx.discoveries.map((d) => (
                <article key={d.id} className="space-y-1 rounded-lg border border-surface-border bg-surface-card p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-base font-semibold text-ink">
                      {labelOf(KIND_OPTIONS, d.kind)} · {usDate(d.taken_at)}
                    </p>
                    <WorkflowButton
                      size="sm"
                      onClick={() => setView((v) => ({ kind: 'discovery', row: d, key: (v.kind === 'discovery' ? v.key : 0) + 1 }))}
                    >
                      Open
                    </WorkflowButton>
                  </div>
                  <p className="text-base text-ink-supporting">By {d.author_name}</p>
                  {d.reasons.length > 0 && (
                    <p className="text-base font-semibold text-ink">
                      {d.reasons.map((r) => reasonLabel.get(r) ?? r).join(', ')}
                    </p>
                  )}
                  {d.in_own_words && <p className="text-base text-ink-secondary">“{d.in_own_words}”</p>}
                  <p className="text-base text-ink-secondary">
                    {[
                      d.has_employer_coverage ? `Employer: ${labelOf(YES_NO_UNSURE_OPTIONS, d.has_employer_coverage as never)}` : null,
                      d.has_individual_coverage ? `Own policy: ${labelOf(YES_NO_UNSURE_OPTIONS, d.has_individual_coverage as never)}` : null,
                      d.product_interest ? labelOf(PRODUCT_INTEREST_OPTIONS, d.product_interest as never) : null,
                      d.coverage_amount_requested != null ? `Asked about ${money(d.coverage_amount_requested)}` : null,
                      d.term_years_requested != null ? `${d.term_years_requested} years` : null,
                      d.monthly_budget != null ? `Budget ${money(d.monthly_budget)}/mo` : null,
                      d.deadline_date ? `Deadline ${usDate(d.deadline_date)}${d.deadline_note ? ` (${d.deadline_note})` : ''}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {d.mortgage && (
                    <p className="text-base text-ink-secondary">
                      {[
                        'Mortgage',
                        d.mortgage.mortgage_balance != null ? money(Number(d.mortgage.mortgage_balance)) : null,
                        d.mortgage.years_remaining != null ? `${d.mortgage.years_remaining} years left` : null,
                        d.mortgage.closing_date ? `closing ${usDate(d.mortgage.closing_date)}` : null,
                        d.mortgage.lender_required != null
                          ? `lender ${d.mortgage.lender_required ? 'required it' : 'did not require it'}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {d.children?.youngest_child_age != null && (
                    <p className="text-base text-ink-secondary">Youngest child {d.children.youngest_child_age}</p>
                  )}
                  {d.review_1035 && (
                    <p className="text-base text-ink-secondary">
                      {[
                        d.review_1035.why_reviewing ? `Why now: ${d.review_1035.why_reviewing}` : null,
                        d.review_1035.has_policy_loans
                          ? `Loans: ${labelOf(YES_NO_UNSURE_OPTIONS, d.review_1035.has_policy_loans as never)}`
                          : null,
                        d.review_1035.health_since_issue
                          ? `Health since issue: ${labelOf(HEALTH_SINCE_ISSUE_OPTIONS, d.review_1035.health_since_issue as never)}`
                          : null,
                        d.review_1035.tobacco_changed_since_issue
                          ? `Tobacco changed: ${labelOf(YES_NO_UNSURE_OPTIONS, d.review_1035.tobacco_changed_since_issue as never)}`
                          : null,
                        d.review_1035.cash_value_seen != null
                          ? `Cash value ${money(Number(d.review_1035.cash_value_seen))}${d.review_1035.cash_value_as_of ? ` as of ${usDate(d.review_1035.cash_value_as_of)}` : ''}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {d.notes && <p className="text-base text-ink-secondary">{d.notes}</p>}
                  {d.edited_at && <p className="text-base text-ink-supporting">Edited {usDate(d.edited_at)}</p>}
                </article>
              ))}
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <ContextLabel>Health entries ({ctx.observations.length})</ContextLabel>
                <WorkflowButton size="sm" icon={Plus} onClick={() => setView({ kind: 'new-info' })}>
                  Add
                </WorkflowButton>
              </div>
              {ctx.observations.map((o) => (
                <article key={o.id} className="space-y-0.5 rounded-lg border border-surface-border bg-surface-card p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-base font-semibold text-ink">True on {usDate(o.observed_on)}</p>
                    <WorkflowButton size="sm" onClick={() => setView({ kind: 'correct-entry', row: o })}>
                      Correct
                    </WorkflowButton>
                  </div>
                  <p className="text-base text-ink">{observationLine(o) || 'Notes only'}</p>
                  <p className="text-base text-ink-supporting">
                    Recorded {usDate(o.recorded_at)} by {o.author_name}
                    {o.edited_at ? ` · corrected ${usDate(o.edited_at)}` : ''}
                  </p>
                </article>
              ))}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
