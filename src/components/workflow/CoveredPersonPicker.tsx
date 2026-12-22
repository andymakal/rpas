'use client'
/**
 * CoveredPersonPicker: who the discovery is about. Shows the referred person and
 * anyone already added from their household as radios, and lets the operator add
 * someone else (a spouse, a child) with a name and a relationship. Adding makes a
 * light customer record in the same household; it never opens a case.
 *
 * Controlled: the host holds the selected person and reloads when it changes.
 */
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { OTHER_PERSON_OPTIONS, type OtherPersonRelationship } from '@/lib/discovery/options'
import type { PersonChoice } from '@/lib/discovery/server'
import { CompactField, compactFieldCls } from './HealthFactsFields'
import { OptionChoice } from './OptionChoice'
import { WorkflowButton } from './primitives'

export function CoveredPersonPicker({
  caseId,
  people,
  selectedId,
  onSelect,
  disabled = false,
}: {
  caseId: string
  people: readonly PersonChoice[]
  selectedId: string
  /** Called with the person chosen; a just-added person comes with the relationship that was picked. */
  onSelect: (personId: string, relationship?: OtherPersonRelationship) => void
  disabled?: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [relationship, setRelationship] = useState<OtherPersonRelationship | null>('spouse')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const relationshipLabel = (r: string | null) => OTHER_PERSON_OPTIONS.find((o) => o.value === r)?.label ?? null
  const options = people.map((p) => {
    const rel = relationshipLabel(p.relationship)
    return { value: p.id, label: `${p.first_name} ${p.last_name}`.trim() + (rel ? ` (${rel})` : '') }
  })

  async function add() {
    if (!first.trim() || !last.trim()) {
      setError('Enter a first and last name.')
      return
    }
    if (!relationship) {
      setError('Pick how they relate.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/discovery/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ case_id: caseId, first_name: first, last_name: last, relationship }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setError(json?.error ?? 'Could not add them. Try again.')
        return
      }
      setAdding(false)
      setFirst('')
      setLast('')
      onSelect((json.data as PersonChoice).id, relationship)
    } catch {
      setError('Could not reach the server. Nobody was added; try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <OptionChoice
          inline
          question="Who is this for?"
          options={options}
          value={selectedId}
          onChange={(next) => next && onSelect(next)}
          disabled={disabled || busy}
        />
        {!adding && (
          <WorkflowButton size="sm" icon={Plus} disabled={disabled} onClick={() => setAdding(true)}>
            Someone else
          </WorkflowButton>
        )}
      </div>
      {adding && (
        <div className="space-y-1.5 rounded-lg bg-brand-subtle p-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <CompactField inline label="First name" htmlFor="person-first">
              <input
                id="person-first"
                value={first}
                disabled={busy}
                onChange={(e) => setFirst(e.target.value)}
                className={`${compactFieldCls} w-36`}
              />
            </CompactField>
            <CompactField inline label="Last name" htmlFor="person-last">
              <input
                id="person-last"
                value={last}
                disabled={busy}
                onChange={(e) => setLast(e.target.value)}
                className={`${compactFieldCls} w-40`}
              />
            </CompactField>
            <OptionChoice
              inline
              options={OTHER_PERSON_OPTIONS}
              value={relationship}
              onChange={setRelationship}
              disabled={busy}
            />
          </div>
          {error && (
            <p role="alert" className="text-base font-semibold text-status-missing-strong">
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <WorkflowButton size="sm" selected disabled={busy} onClick={() => void add()}>
              {busy ? 'Adding…' : 'Add'}
            </WorkflowButton>
            <WorkflowButton size="sm" disabled={busy} onClick={() => { setAdding(false); setError(null) }}>
              Cancel
            </WorkflowButton>
          </div>
        </div>
      )}
    </div>
  )
}
