'use client'
/**
 * DiscoverySummary: a read-only look at the light discovery taken for a referral,
 * for the dark referral page. The producer who picks up a quote request or an
 * appointment sees what the customer said they want, and the health picture,
 * before reaching out. It shows nothing when no discovery was taken.
 *
 * One block per person a discovery was taken for (the referred person, then a
 * spouse or child). It records what the customer said; it never advises. The
 * form to take or correct a discovery is the light Discovery panel in Triage.
 */
import { useEffect, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import {
  HEALTH_SINCE_ISSUE_OPTIONS,
  KIND_OPTIONS,
  OTHER_PERSON_OPTIONS,
  PRODUCT_INTEREST_OPTIONS,
  YES_NO_UNSURE_OPTIONS,
  labelOf,
  type TobaccoStatus,
} from '@/lib/discovery/options'
import { formatHeight, healthText, tobaccoText } from '@/lib/discovery/rules'
import type { DiscoveryContext, DiscoveryRow } from '@/lib/discovery/server'

function money(n: number | null): string | null {
  return n == null ? null : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

function usDate(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${m}/${d}/${y}`
}

function healthLine(ctx: DiscoveryContext): string {
  const cur = ctx.current
  const legacy = !cur ? ctx.legacy : null
  const tobacco = cur?.tobacco_status ?? legacy?.tobacco_status ?? null
  const build = [
    formatHeight(cur?.height_in ?? legacy?.height_in ?? null),
    (cur?.weight_lb ?? legacy?.weight_lb) != null ? `${cur?.weight_lb ?? legacy?.weight_lb} lb` : null,
  ]
    .filter(Boolean)
    .join(', ')
  return [
    tobacco ? tobaccoText(tobacco as TobaccoStatus, cur?.tobacco_last_used ?? null) : null,
    cur?.health_rating ? `Health ${healthText(cur.health_rating).toLowerCase()}` : null,
    build || null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function details(d: DiscoveryRow): string {
  return [
    d.has_employer_coverage ? `Employer coverage: ${labelOf(YES_NO_UNSURE_OPTIONS, d.has_employer_coverage as never)}` : null,
    d.has_individual_coverage ? `Own policy: ${labelOf(YES_NO_UNSURE_OPTIONS, d.has_individual_coverage as never)}` : null,
    d.product_interest ? labelOf(PRODUCT_INTEREST_OPTIONS, d.product_interest as never) : null,
    d.coverage_amount_requested != null ? `Asked about ${money(d.coverage_amount_requested)}` : null,
    d.term_years_requested != null ? `${d.term_years_requested} years` : null,
    d.monthly_budget != null ? `Budget ${money(d.monthly_budget)}/mo` : null,
    d.mortgage
      ? [
          'Mortgage',
          d.mortgage.mortgage_balance != null ? money(Number(d.mortgage.mortgage_balance)) : null,
          d.mortgage.years_remaining != null ? `${d.mortgage.years_remaining} years left` : null,
        ]
          .filter(Boolean)
          .join(' ')
      : null,
    d.children?.youngest_child_age != null ? `Youngest child ${d.children.youngest_child_age}` : null,
    d.review_1035?.why_reviewing ? `Why now: ${d.review_1035.why_reviewing}` : null,
    d.review_1035?.health_since_issue
      ? `Health since issue: ${labelOf(HEALTH_SINCE_ISSUE_OPTIONS, d.review_1035.health_since_issue as never)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function DiscoverySummary({ caseId }: { caseId: string }) {
  const [people, setPeople] = useState<{ ctx: DiscoveryContext; relationship: string | null }[] | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const get = async (customerId?: string) => {
          const q = customerId ? `&customer_id=${encodeURIComponent(customerId)}` : ''
          const res = await fetch(`/api/discovery?case_id=${encodeURIComponent(caseId)}${q}`, { cache: 'no-store' })
          if (!res.ok) return null
          return ((await res.json()) as { data: DiscoveryContext }).data
        }
        const main = await get()
        if (!main || cancelled) return
        const out = [{ ctx: main, relationship: null as string | null }]
        // A household member with a relationship has had a discovery taken on this referral.
        for (const p of main.people.filter((x) => !x.is_referred && x.relationship)) {
          const c = await get(p.id)
          if (c) out.push({ ctx: c, relationship: p.relationship })
        }
        if (!cancelled) setPeople(out.filter((x) => x.ctx.discoveries.length > 0))
      } catch {
        if (!cancelled) setPeople([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [caseId])

  if (!people || people.length === 0) return null

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
      <h2 className="text-xs font-medium text-slate-400 uppercase tracking-wide flex items-center gap-1.5">
        <ClipboardList className="w-3.5 h-3.5" /> Discovery
      </h2>
      {people.map(({ ctx, relationship }) => {
        const d = ctx.discoveries[0]
        const reasons = new Map(ctx.reasons.map((r) => [r.code, r.label]))
        const health = healthLine(ctx)
        const rel = relationship ? labelOf(OTHER_PERSON_OPTIONS, relationship as never) : null
        return (
          <div key={ctx.customer.id} className="space-y-1">
            <p className="text-sm font-semibold text-slate-100">
              {ctx.customer.first_name} {ctx.customer.last_name}
              {rel ? <span className="font-normal text-slate-400"> ({rel})</span> : null}
              <span className="font-normal text-slate-500">
                {' '}
                · {labelOf(KIND_OPTIONS, d.kind)} · {usDate(d.taken_at)} by {d.author_name}
              </span>
            </p>
            {d.reasons.length > 0 && (
              <p className="text-sm text-slate-200">{d.reasons.map((r) => reasons.get(r) ?? r).join(', ')}</p>
            )}
            {d.in_own_words && <p className="text-sm text-slate-300">“{d.in_own_words}”</p>}
            {details(d) && <p className="text-sm text-slate-400">{details(d)}</p>}
            {health && <p className="text-sm text-slate-400">{health}</p>}
            {d.notes && <p className="text-sm text-slate-400">{d.notes}</p>}
          </div>
        )
      })}
    </div>
  )
}
