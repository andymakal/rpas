'use client'
/**
 * Quote Follow-Up: the HOST for the QuoteFollowUpPanel.
 *
 * Owns the data wiring only: fetch the live quote list for the chosen scope,
 * reserve the next free quote (so two people never land on the same customer),
 * persist each outcome, and advance. The panel owns everything the operator sees
 * and chooses.
 *
 * Scope: "My quotes" is the signed-in person's own quotes. "All quotes" is every
 * quote, each marked as owned (by whom) or available. Anyone can take an
 * unowned quote, never forced: a producer who finishes their own can switch to
 * All and take what nobody has.
 *
 * Coordination reuses the shared work-reservation lease (a soft, self-expiring
 * hint that changes no business record). Skip pushes a quote to the back of this
 * session's order; it is not recorded anywhere.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import {
  BinaryChoice,
  StatusPanel,
  WorkCompleteState,
  WorkflowButton,
} from '@/components/workflow'
import { useWorkReservation } from '@/lib/reservations/useWorkReservation'
import type { QuoteItem, QuoteCounts, QuoteScope, QuoteTeamMember } from '@/lib/quote-follow-up/worklist'
import { QuoteFollowUpPanel, type ReachedPayload } from './QuoteFollowUpPanel'

type Loaded = {
  scope: QuoteScope
  items: QuoteItem[]
  counts: QuoteCounts
  team: QuoteTeamMember[]
  producerId: string
}

export function QuoteFollowUpClient() {
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  // Everything this session has worked, and the order of skipped quotes.
  const [handled, setHandled] = useState<Set<string>>(new Set())
  const [skipOrder, setSkipOrder] = useState<string[]>([])
  const [workedCount, setWorkedCount] = useState(0)
  // True when quotes remain but a teammate holds every one of them right now.
  const [allHeld, setAllHeld] = useState(false)
  const scopeRef = useRef<QuoteScope | null>(null)

  const { reserveNext, release } = useWorkReservation({
    activity: 'quote_follow_up',
    subjectType: 'customer',
  })

  const fetchList = useCallback(async (scope: QuoteScope | null): Promise<Loaded | null> => {
    try {
      const qs = scope ? `?scope=${scope}` : ''
      const res = await fetch(`/api/quote-follow-up${qs}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setLoadError(json?.error ?? 'Could not load the quotes.')
        return null
      }
      const loaded: Loaded = {
        scope: json.data.scope as QuoteScope,
        items: json.data.items as QuoteItem[],
        counts: json.data.counts as QuoteCounts,
        team: (json.data.team ?? []) as QuoteTeamMember[],
        producerId: json.data.producer_id as string,
      }
      scopeRef.current = loaded.scope
      setData(loaded)
      setLoadError(null)
      return loaded
    } catch {
      setLoadError('Could not reach the server to load the quotes.')
      return null
    }
  }, [])

  /** Items still to work this session, un-skipped first, skipped at the back in
   * the order they were skipped. */
  const orderItems = useCallback(
    (items: QuoteItem[], handledSet: Set<string>, skips: string[]): QuoteItem[] => {
      const remaining = items.filter((i) => !handledSet.has(i.case_id))
      if (skips.length === 0) return remaining
      const idx = new Map(skips.map((k, n) => [k, n]))
      const fresh = remaining.filter((i) => !idx.has(i.case_id))
      const skipped = remaining
        .filter((i) => idx.has(i.case_id))
        .sort((a, b) => (idx.get(a.case_id) ?? 0) - (idx.get(b.case_id) ?? 0))
      return [...fresh, ...skipped]
    },
    [],
  )

  /** Reserve and open the first free quote in the ordered list. */
  const pickNext = useCallback(
    async (ordered: QuoteItem[]) => {
      if (ordered.length === 0) {
        setCurrentId(null)
        setAllHeld(false)
        return
      }
      try {
        const customerIds = Array.from(new Set(ordered.map((i) => i.customer_id)))
        const reserved = await reserveNext(customerIds)
        const item = reserved ? ordered.find((i) => i.customer_id === reserved) ?? null : null
        setCurrentId(item?.case_id ?? null)
        setAllHeld(!item)
      } catch {
        setCurrentId(null)
        setAllHeld(false)
        setLoadError('Could not reserve a quote to work. Try again.')
      }
    },
    [reserveNext],
  )

  // Open: load the caller's natural scope, then land on the first free quote.
  const openedRef = useRef(false)
  useEffect(() => {
    if (openedRef.current) return
    openedRef.current = true
    void (async () => {
      const loaded = await fetchList(null)
      setLoading(false)
      if (loaded) await pickNext(orderItems(loaded.items, new Set(), []))
    })()
  }, [fetchList, pickNext, orderItems])

  const switchScope = useCallback(
    async (scope: QuoteScope) => {
      if (scopeRef.current === scope) return
      setActionError(null)
      await release()
      const fresh = new Set<string>()
      setHandled(fresh)
      setSkipOrder([])
      setWorkedCount(0)
      const loaded = await fetchList(scope)
      if (loaded) await pickNext(orderItems(loaded.items, fresh, []))
    },
    [fetchList, pickNext, orderItems, release],
  )

  const current = useMemo(
    () => data?.items.find((i) => i.case_id === currentId) ?? null,
    [data, currentId],
  )

  async function post(caseId: string, body: Record<string, unknown>): Promise<boolean> {
    const res = await fetch(`/api/quote-follow-up/${caseId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      setActionError(json?.error ?? 'Could not save.')
      return false
    }
    return true
  }

  /** After a recorded outcome: mark handled, free the lease, reload, advance. */
  async function finishCurrent(caseId: string) {
    const nextHandled = new Set(handled)
    nextHandled.add(caseId)
    setHandled(nextHandled)
    setWorkedCount((n) => n + 1)
    await release()
    const loaded = await fetchList(scopeRef.current)
    if (loaded) await pickNext(orderItems(loaded.items, nextHandled, skipOrder))
  }

  /** Take the quote or hand it to a teammate. Stays on the quote when it is
   * still on this list; if it left the list (assigned away from "My quotes"),
   * move to the next one. */
  async function onAssign(producerId: string) {
    if (!current) return
    const caseId = current.case_id
    setBusy(true)
    setActionError(null)
    try {
      await post(caseId, {
        action: 'assign',
        producer_id: producerId,
        expected_owner_id: current.owner_id,
      })
      const loaded = await fetchList(scopeRef.current)
      if (loaded && !loaded.items.some((i) => i.case_id === caseId)) {
        await release()
        await pickNext(orderItems(loaded.items, handled, skipOrder))
      }
    } catch {
      setActionError('Could not reach the server to change the owner.')
    } finally {
      setBusy(false)
    }
  }
  async function onReached(payload: ReachedPayload) {
    if (!current) return
    setBusy(true)
    setActionError(null)
    try {
      if (payload.outcome === 'move_forward' && payload.start === 'appointment' && payload.appointment) {
        // The calendar is the spine: the appointment is a calendar block that
        // references this quote. It also carries the double-booking guard, so a
        // conflict surfaces here before the quote moves.
        const apptRes = await fetch('/api/calendar/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customer_id: current.customer_id,
            date: payload.appointment.date,
            clock: payload.appointment.clock,
            producer_id: payload.appointment.producerId,
            source_type: 'case',
            source_id: current.case_id,
            location: current.phone ?? undefined,
            notes: payload.note || undefined,
          }),
        })
        const apptJson = await apptRes.json().catch(() => null)
        if (!apptRes.ok) {
          setActionError(apptJson?.error ?? 'Could not save the appointment.')
          return
        }
        // Hand over the .ics to send from Outlook (Right Path never sends it).
        if (apptJson?.data?.ics) {
          const a = document.createElement('a')
          a.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(apptJson.data.ics)}`
          a.download = apptJson.data.ics_filename ?? 'appointment.ics'
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
        }
      }
      const ok = await post(current.case_id, {
        action: 'reached',
        outcome: payload.outcome,
        note: payload.note,
        follow_up_date: payload.follow_up_date,
        start: payload.start,
        appointment_date: payload.appointment?.date,
      })
      if (!ok) return
      await finishCurrent(current.case_id)
    } catch {
      setActionError('Could not reach the server to record the call.')
    } finally {
      setBusy(false)
    }
  }

  async function onNotReached(note: string, sendToLsp: boolean) {
    if (!current) return
    setBusy(true)
    setActionError(null)
    try {
      const ok = await post(current.case_id, { action: 'not_reached', note, send_to_lsp: sendToLsp })
      if (!ok) return
      await finishCurrent(current.case_id)
    } catch {
      setActionError('Could not reach the server to record the call.')
    } finally {
      setBusy(false)
    }
  }

  async function onSkip() {
    if (!current || !data) return
    const nextSkips = [...skipOrder.filter((k) => k !== current.case_id), current.case_id]
    setSkipOrder(nextSkips)
    setActionError(null)
    await release()
    const loaded = await fetchList(scopeRef.current)
    if (loaded) await pickNext(orderItems(loaded.items, handled, nextSkips))
  }

  async function checkAgain() {
    setHandled(new Set())
    setSkipOrder([])
    setWorkedCount(0)
    setLoading(true)
    const loaded = await fetchList(scopeRef.current)
    setLoading(false)
    if (loaded) await pickNext(orderItems(loaded.items, new Set(), []))
  }

  if (loading) return <p className="text-base text-ink-supporting">Loading quotes…</p>

  if (loadError && !data) {
    return (
      <div className="space-y-3">
        <p className="text-base text-status-missing-strong">{loadError}</p>
        <WorkflowButton onClick={() => void checkAgain()}>Try again</WorkflowButton>
      </div>
    )
  }
  if (!data) return null

  const { scope, counts } = data
  const scopeToggle = (
    <BinaryChoice
      options={[
        { value: 'mine', label: `My quotes (${counts.mine})` },
        { value: 'all', label: `All quotes (${counts.total})` },
      ]}
      value={scope}
      onChange={(v) => { if (v) void switchScope(v) }}
      disabled={busy}
    />
  )

  const onMineAndNoneLeft = scope === 'mine'
  const availableToTake = counts.unowned

  return (
    <div className="max-w-2xl space-y-4">
      {scopeToggle}
      {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}

      {current ? (
        <QuoteFollowUpPanel
          key={current.case_id}
          item={current}
          team={data.team}
          myProducerId={data.producerId}
          busy={busy}
          errorText={actionError}
          onAssign={(pid) => void onAssign(pid)}
          onReached={(p) => void onReached(p)}
          onNotReached={(n, lsp) => void onNotReached(n, lsp)}
          onSkip={() => void onSkip()}
        />
      ) : !allHeld ? (
        // Nothing left to work in this scope (empty, or all worked this session).
        <div className="space-y-3">
          <WorkCompleteState
            done={workedCount > 0}
            title={onMineAndNoneLeft ? 'No quotes of yours left to follow up.' : 'No quotes left to follow up.'}
            body={
              workedCount > 0
                ? `You followed up on ${workedCount} ${workedCount === 1 ? 'quote' : 'quotes'}.`
                : onMineAndNoneLeft
                  ? 'None of your quotes are waiting.'
                  : 'No quotes are waiting right now.'
            }
            onCheckAgain={() => void checkAgain()}
            footerIcon={ClipboardList}
            footerLabel="Quote follow-up"
          />
          {onMineAndNoneLeft && availableToTake > 0 && (
            <StatusPanel tone="empty">
              {availableToTake} {availableToTake === 1 ? 'quote has' : 'quotes have'} no owner. You can take
              them if you want to help.
            </StatusPanel>
          )}
          {onMineAndNoneLeft && counts.total > counts.mine && (
            <WorkflowButton className="w-full justify-center" onClick={() => void switchScope('all')}>
              See all quotes
            </WorkflowButton>
          )}
        </div>
      ) : allHeld ? (
        <WorkCompleteState
          title="Teammates are working the rest."
          body="Every quote left on this list is open with someone else right now."
          onCheckAgain={() => void checkAgain()}
          footerIcon={ClipboardList}
          footerLabel="Quote follow-up"
        />
      ) : null}
    </div>
  )
}
