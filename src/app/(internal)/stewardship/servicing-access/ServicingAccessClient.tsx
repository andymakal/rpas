'use client'

/**
 * Servicing Access: the working screen for customers whose signed
 * servicing-agent authorization is in hand.
 *
 * It opens on the customer who most needs work (the signed form still has to go
 * to the carrier, oldest first; then a carrier correction; then a carrier
 * follow-up that has come due, oldest first). A dropdown lists everyone in
 * Servicing Access, including customers simply waiting on the carrier, so any of
 * them can be opened (a carrier often confirms early). Find a customer reaches
 * anyone. A recorded step that finishes the customer's part for now (email sent,
 * carrier follow-up recorded) moves to the next customer; the last carrier
 * confirmation opens the customer's determination.
 *
 * The population and eligibility come from the server exactly as My Work
 * counts them.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, FileCheck2, RefreshCw } from 'lucide-react'
import { WorkCompleteState, SearchSelect, type SearchSelectOption } from '@/components/workflow'
import { useWorkReservation } from '@/lib/reservations/useWorkReservation'
import { StewardshipTask } from '../StewardshipClient'
import { CustomerSearch, type CustomerSearchHit } from '@/components/CustomerSearch'

type PopulationCustomer = {
  id: string
  first_name: string | null
  last_name: string | null
}

type PopulationItem = {
  id: string
  customer: PopulationCustomer
  queue: string
  form_received_at: string | null
  submitted_at: string | null
  follow_up_due: string | null
  follow_up_due_now?: boolean
  carrier_correction: string | null
}

type SearchResult = CustomerSearchHit

function fullName(c: PopulationCustomer): string {
  return `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || 'this customer'
}

function shortDate(value: string | null | undefined): string | null {
  if (!value) return null
  const d = value.length <= 10 ? new Date(`${value}T00:00:00`) : new Date(value)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

const time = (v: string | null | undefined): number => {
  if (!v) return 0
  const t = (v.length <= 10 ? new Date(`${v}T00:00:00`) : new Date(v)).getTime()
  return Number.isNaN(t) ? 0 : t
}

/** Where a customer stands, for ordering and the dropdown line. */
function standing(it: PopulationItem): { rank: number; key: number; line: string } {
  if (it.queue !== 'waiting-for-carrier') {
    return { rank: 0, key: time(it.form_received_at), line: `Email the carrier · form received ${shortDate(it.form_received_at) ?? ''}`.trim() }
  }
  if (it.carrier_correction) {
    return { rank: 1, key: time(it.submitted_at), line: 'Carrier asked for a correction' }
  }
  if (it.follow_up_due_now) {
    return { rank: 2, key: time(it.follow_up_due), line: `Carrier follow-up due ${shortDate(it.follow_up_due) ?? ''}`.trim() }
  }
  return { rank: 3, key: time(it.follow_up_due), line: `Waiting on carrier · follow-up ${shortDate(it.follow_up_due) ?? ''}`.trim() }
}

/** Needs work now (not simply waiting on the carrier). */
const actionable = (it: PopulationItem) => standing(it).rank < 3

export function ServicingAccessClient({
  projectId = null,
  actorTimeZone = null,
  initialItemId = null,
  version = 'b',
}: {
  /** Layout under comparison: 'a' the previous panel, 'b' the one-step panel. */
  version?: 'a' | 'b'
  /** When set, the session is scoped to this project's servicing-access population. */
  projectId?: string | null
  /** Reserved for parity with the board's population fetch. */
  actorTimeZone?: string | null
  /** Open this item first (the customer whose signed form was just recorded). */
  initialItemId?: string | null
}) {
  void actorTimeZone
  const router = useRouter()

  const [items, setItems] = useState<PopulationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [handled, setHandled] = useState(0)

  const { reserveNext, reserveOne, release } = useWorkReservation({
    activity: 'servicing_access',
    subjectType: 'stewardship_outreach',
  })

  const load = useCallback(async (): Promise<PopulationItem[] | null> => {
    setError(null)
    try {
      const params = new URLSearchParams({ population: 'servicing-access' })
      if (projectId) params.set('project_id', projectId)
      const res = await fetch(`/api/stewardship?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) { setError(json?.error ?? 'Failed to load servicing access work.'); return null }
      const list = ((json.data.items ?? []) as PopulationItem[]).slice().sort((a, b) => {
        const sa = standing(a), sb = standing(b)
        return sa.rank - sb.rank || sa.key - sb.key
      })
      setItems(list)
      return list
    } catch {
      setError('Network error loading servicing access work. Try again.')
      return null
    } finally {
      setLoading(false)
    }
  }, [projectId])

  // Open the first customer who needs work and nobody else is working.
  const openFirst = useCallback(async (list: PopulationItem[], skip?: string) => {
    const candidates = list.filter(it => actionable(it) && it.id !== skip).map(it => it.id)
    if (candidates.length === 0) { setOpenId(null); return }
    try {
      setOpenId(await reserveNext(candidates))
    } catch {
      setError('Could not reserve the next customer. Try again.')
    }
  }, [reserveNext])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void load().then(list => {
      if (!list) return
      if (initialItemId) {
        void reserveOne(initialItemId).finally(() => setOpenId(initialItemId))
        return
      }
      void openFirst(list)
    })
  }, [load, openFirst, reserveOne, initialItemId])

  const openCustomerItem = useCallback(async (itemId: string) => {
    await reserveOne(itemId)
    setOpenId(itemId)
  }, [reserveOne])

  // This customer's part is done for now: move to the next one who needs work.
  const advance = useCallback(async () => {
    const done = openId
    setHandled(h => h + 1)
    await release()
    setOpenId(null)
    const list = await load()
    if (list) await openFirst(list, done ?? undefined)
  }, [openId, release, load, openFirst])

  // The last carrier confirmation finished the request: open determination for
  // this customer, or move on when no review project owns one.
  const handleComplete = useCallback((info: { customerId: string | null; reviewProjectId: string | null }) => {
    void release()
    if (info.reviewProjectId) {
      const url = info.customerId
        ? `/projects/${info.reviewProjectId}/review?customer_id=${encodeURIComponent(info.customerId)}`
        : `/projects/${info.reviewProjectId}/review`
      router.push(url)
      return
    }
    void advance()
  }, [release, router, advance])

  const [searchError, setSearchError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const openCustomer = useCallback(async (customerId: string) => {
    setOpening(true)
    setSearchError(null)
    try {
      const res = await fetch('/api/stewardship/servicing-access/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customerId }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.data?.item_id) {
        setSearchError(json?.error ?? 'Could not open this customer for servicing access.')
        return
      }
      await openCustomerItem(json.data.item_id as string)
    } catch {
      setSearchError('Network error opening the customer.')
    } finally {
      setOpening(false)
    }
  }, [openCustomerItem])

  const options: SearchSelectOption[] = useMemo(
    () => items.map(it => ({ value: it.id, label: fullName(it.customer), detail: standing(it).line })),
    [items],
  )

  const reloadAndOpen = () => {
    setLoading(true)
    void load().then(list => { if (list) void openFirst(list) })
  }

  const pickers = (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <SearchSelect
            id="sa-customer"
            label={`Servicing Access (${items.length})`}
            options={options}
            value={openId}
            onSelect={v => { void openCustomerItem(v) }}
            placeholder="Pick a customer"
            searchPlaceholder="Type a name…"
            emptyText="No customer matches."
          />
        </div>
        <button
          type="button"
          onClick={() => { setLoading(true); void load() }}
          aria-label="Refresh servicing access"
          className="mb-1.5 text-ink-supporting transition-colors hover:text-ink"
        >
          <RefreshCw className="size-4" aria-hidden />
        </button>
      </div>
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Find a customer</p>
        <CustomerSearch<SearchResult>
          scopePicker={{ projectId, defaultChoice: projectId ? 'project' : 'myWork' }}
          onSelect={r => { void openCustomer(r.id) }}
          placeholder="Search by name or phone…"
          ariaLabel="Find a customer by name or phone"
        />
        {searchError && <p className="text-sm text-status-missing-strong">{searchError}</p>}
        {opening && (
          <p className="flex items-center gap-1.5 text-sm text-ink-supporting">
            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Opening…
          </p>
        )}
      </div>
    </div>
  )

  if (loading && !openId) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-surface-border bg-surface-card p-6 text-ink-supporting">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading servicing access…
      </div>
    )
  }

  if (error && !openId) {
    return (
      <div className="space-y-4">
        {pickers}
        <div className="space-y-4 rounded-2xl border border-tag-blocked-border bg-tag-blocked-fill p-6 text-tag-blocked-text">
          <p>{error}</p>
          <button
            type="button"
            onClick={reloadAndOpen}
            className="inline-flex items-center gap-2 rounded-xl border border-surface-border-strong bg-surface-card px-4 py-2 text-base font-medium text-ink-secondary transition-colors hover:bg-surface-muted"
          >
            <RefreshCw className="size-4" aria-hidden /> Try again
          </button>
        </div>
      </div>
    )
  }

  const waiting = items.filter(it => !actionable(it)).length

  return (
    <div className="space-y-4">
      {pickers}
      {openId ? (
        <StewardshipTask
          key={openId}
          itemId={openId}
          forceServicingAccess
          servicingVersion={version}
          hideBackHeader
          onAdvanceToNext={() => { void advance() }}
          onComplete={handleComplete}
          onBack={() => { void load() }}
        />
      ) : (
        <WorkCompleteState
          done={handled > 0}
          title="All caught up"
          body={waiting > 0 ? `${waiting} waiting on the carrier. Pick one above if the carrier confirms early.` : undefined}
          onCheckAgain={reloadAndOpen}
          footerIcon={FileCheck2}
          footerLabel="Servicing Access"
        />
      )}
    </div>
  )
}
