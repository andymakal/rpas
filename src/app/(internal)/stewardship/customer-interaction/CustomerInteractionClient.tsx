'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, MessageSquare, RefreshCw } from 'lucide-react'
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
  /** Timestamp of the newest recorded interaction, or null. */
  last_touch_at?: string | null
  /** The event-specific type of the newest recorded interaction. */
  last_interaction_type?: string | null
  /** The promised callback / signature-chase date, or null. */
  next_follow_up?: string | null
  /** Whether that follow-up is due on the actor's calendar. */
  interaction_follow_up_due?: boolean
}

type SearchResult = CustomerSearchHit

function fullName(c: PopulationCustomer): string {
  return `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || 'this customer'
}

/** A short date for a date-only (YYYY-MM-DD) or ISO value. */
function formatDateOnly(value: string | null | undefined): string | null {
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

/** Work order: follow-ups that are due first (the one due longest ago leads),
 * then everyone else, the one who has waited longest since the last interaction
 * first. Nobody is hidden. */
function workOrder(items: PopulationItem[]): PopulationItem[] {
  const due = items
    .filter(it => it.interaction_follow_up_due)
    .sort((a, b) => time(a.next_follow_up) - time(b.next_follow_up))
  const rest = items
    .filter(it => !it.interaction_follow_up_due)
    .sort((a, b) => time(a.last_touch_at) - time(b.last_touch_at))
  return [...due, ...rest]
}

export function CustomerInteractionClient({
  projectId = null,
  actorTimeZone = null,
  version = 'a',
}: {
  version?: 'a' | 'b'
  /** When set, the session is scoped to this project's customer-interaction
   * population (carried to the server fetch exactly as the board does). */
  projectId?: string | null
  /** Reserved for parity with the board's population fetch. */
  actorTimeZone?: string | null
}) {
  void actorTimeZone

  const [items, setItems] = useState<PopulationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // The conversation open right now. null when none is open.
  const [openId, setOpenId] = useState<string | null>(null)
  // Whether anything was handled this session (drives the finish state's look).
  const [handled, setHandled] = useState(false)

  const router = useRouter()

  // Soft reservation so two employees never land on the same conversation.
  const { reserveNext, reserveOne, release } = useWorkReservation({
    activity: 'customer_interaction',
    subjectType: 'stewardship_outreach',
  })

  // Fetch the population, in work order. Returns the ordered list (null on failure).
  const load = useCallback(async (): Promise<PopulationItem[] | null> => {
    setError(null)
    try {
      const params = new URLSearchParams({ population: 'customer-interaction' })
      if (projectId) params.set('project_id', projectId)
      const res = await fetch(`/api/stewardship?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) { setError(json?.error ?? 'Failed to load customer interaction work.'); return null }
      const ordered = workOrder((json.data.items ?? []) as PopulationItem[])
      setItems(ordered)
      return ordered
    } catch {
      setError('Network error loading customer interaction work. Try again.')
      return null
    } finally {
      setLoading(false)
    }
  }, [projectId])

  // Open the oldest conversation nobody else is working. Null leaves the
  // finish state showing.
  const openOldest = useCallback(async (list: PopulationItem[]) => {
    if (list.length === 0) { setOpenId(null); return }
    try {
      setOpenId(await reserveNext(list.map(it => it.id)))
    } catch {
      setError('Could not reserve the next customer. Try again.')
    }
  }, [reserveNext])

  // Land on the oldest conversation as soon as the list is in.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void load().then(list => { if (list) void openOldest(list) })
  }, [load, openOldest])

  // Pick a specific conversation from the dropdown.
  const openConversation = useCallback(async (itemId: string) => {
    await reserveOne(itemId)
    setOpenId(itemId)
  }, [reserveOne])

  // A conversation is resolved (signed authorization received, or a refusal):
  // release it, refresh the list, and move to the next oldest.
  const advance = useCallback(async () => {
    setHandled(true)
    await release()
    setOpenId(null)
    const list = await load()
    if (list) await openOldest(list)
  }, [release, load, openOldest])

  // The signed form was just recorded: carry straight on to this same customer's
  // Servicing Access step instead of dropping them into a list.
  const goToServicingAccess = useCallback(async (itemId: string) => {
    setHandled(true)
    await release()
    const q = new URLSearchParams({ item_id: itemId })
    if (projectId) q.set('project_id', projectId)
    router.push(`/stewardship/servicing-access?${q.toString()}`)
  }, [release, router, projectId])

  // Open a customer found by search, even one not on the list yet. The server
  // ensures a durable row exists (created only on this deliberate action).
  const [searchError, setSearchError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const openCustomer = useCallback(async (customerId: string) => {
    setOpening(true)
    setSearchError(null)
    try {
      const res = await fetch('/api/stewardship/customer-interaction/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customerId }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.data?.item_id) {
        setSearchError(json?.error ?? 'Could not open this customer for interaction.')
        return
      }
      await openConversation(json.data.item_id as string)
    } catch {
      setSearchError('Network error opening the customer.')
    } finally {
      setOpening(false)
    }
  }, [openConversation])

  const options: SearchSelectOption[] = useMemo(() => items.map(it => {
    const followUp = formatDateOnly(it.next_follow_up)
    const last = formatDateOnly(it.last_touch_at)
    const bits = [
      it.interaction_follow_up_due && followUp ? `Follow-up due ${followUp}` : followUp ? `Follow-up ${followUp}` : null,
      last ? `Last interaction ${last}` : null,
    ].filter(Boolean)
    return { value: it.id, label: fullName(it.customer), detail: bits.join(' · ') || undefined }
  }), [items])

  // The pickers: the conversation dropdown and a search that reaches anyone,
  // so a customer who just responded can always be opened, including after a
  // failed load.
  const pickers = (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <SearchSelect
            id="ci-conversation"
            label={`Customer Interaction (${items.length})`}
            options={options}
            value={openId}
            onSelect={v => { void openConversation(v) }}
            placeholder="Pick a customer"
            searchPlaceholder="Type a name…"
            emptyText="No customer matches."
          />
        </div>
        <button
          type="button"
          onClick={() => { setLoading(true); void load() }}
          aria-label="Refresh customer interactions"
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
        {searchError && <p className="text-sm text-rose-700">{searchError}</p>}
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
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading customer interactions…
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
            onClick={() => { setError(null); setLoading(true); void load().then(list => { if (list) void openOldest(list) }) }}
            className="inline-flex items-center gap-2 rounded-xl border border-surface-border-strong bg-surface-card px-4 py-2 text-base font-medium text-ink-secondary transition-colors hover:bg-surface-muted"
          >
            <RefreshCw className="size-4" aria-hidden /> Try again
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {pickers}
      {openId ? (
        // The three-column working layout. Recording a message stays on the
        // customer; a resolved outcome (signed authorization, refusal) moves on
        // to the next oldest conversation.
        <StewardshipTask
          key={openId}
          itemId={openId}
          forceCustomerInteraction
          interactionVersion={version}
          onSignedFormRecorded={version === 'b' ? (id => { void goToServicingAccess(id) }) : undefined}
          hideBackHeader
          onAdvanceToNext={() => { void advance() }}
          onBack={() => { void advance() }}
        />
      ) : (
        <WorkCompleteState
          done={handled}
          title="All caught up"
          onCheckAgain={() => { setLoading(true); void load().then(list => { if (list) void openOldest(list) }) }}
          footerIcon={MessageSquare}
          footerLabel="Customer Interaction"
        />
      )}
    </div>
  )
}
