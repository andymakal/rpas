'use client'
/**
 * TriageDiscovery: the light Discovery panel embedded in the Triage workbench.
 *
 * Who is this for (the referred person, or someone in their household), then the
 * discovery form. A saved discovery reopens in place; otherwise the form is
 * blank, prefilled from the referral. The panel owns the answers and the rules;
 * this only loads the context for the open referral and reloads after a save.
 */
import { useCallback, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { CoveredPersonPicker, DiscoveryPanel } from '@/components/workflow'
import type { OtherPersonRelationship } from '@/lib/discovery/options'
import type { DiscoveryContext } from '@/lib/discovery/server'

export function TriageDiscovery({ caseId }: { caseId: string }) {
  const [ctx, setCtx] = useState<DiscoveryContext | null>(null)
  const [personId, setPersonId] = useState<string | null>(null)
  // A person just added has no discovery yet, so their relationship is held here until one is saved.
  const [added, setAdded] = useState<Record<string, OtherPersonRelationship>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [formKey, setFormKey] = useState(0)

  const load = useCallback(
    async (person: string | null) => {
      setError(null)
      try {
        const who = person ? `&customer_id=${encodeURIComponent(person)}` : ''
        const res = await fetch(`/api/discovery?case_id=${encodeURIComponent(caseId)}${who}`, { cache: 'no-store' })
        const json = await res.json().catch(() => null)
        if (!res.ok) {
          setError(json?.error ?? 'Could not load the discovery.')
          return
        }
        setCtx(json.data as DiscoveryContext)
        setFormKey((k) => k + 1)
      } catch {
        setError('Could not reach the server to load the discovery.')
      }
    },
    [caseId],
  )

  useEffect(() => {
    void load(null)
  }, [load])

  if (error) return <p className="text-base font-semibold text-status-missing-strong">{error}</p>
  if (!ctx) return <p className="text-base text-ink-supporting">Loading…</p>

  const people = ctx.people.map((p) => ({ ...p, relationship: p.relationship ?? added[p.id] ?? null }))
  const view: DiscoveryContext = { ...ctx, people }
  const existing = ctx.discoveries[0]
  const linkedHealth = existing
    ? (() => {
        const mine = ctx.observations.filter((o) => o.discovery_id === existing.id)
        return mine.length === 0 ? null : mine.reduce((a, b) => (a.recorded_at <= b.recorded_at ? a : b))
      })()
    : null

  return (
    <div className="space-y-3">
      <CoveredPersonPicker
        caseId={ctx.case.id}
        people={people}
        selectedId={ctx.customer.id}
        onSelect={(id, relationship) => {
          if (relationship) setAdded((m) => ({ ...m, [id]: relationship }))
          const next = id === ctx.case.customer_id ? null : id
          setPersonId(next)
          setSaved(false)
          void load(next)
        }}
      />
      {saved && (
        <p role="status" className="flex items-center gap-1.5 text-base font-semibold text-brand-hover">
          <Check className="size-4" aria-hidden /> Saved
        </p>
      )}
      <DiscoveryPanel
        key={`${ctx.customer.id}-${existing?.id ?? 'new'}-${formKey}`}
        context={view}
        mode={existing ? 'correct' : 'new'}
        existing={existing}
        linkedHealth={linkedHealth}
        source="triage_call"
        onSaved={() => {
          void load(personId).then(() => {
            setSaved(true)
            window.setTimeout(() => setSaved(false), 4000)
          })
        }}
      />
    </div>
  )
}