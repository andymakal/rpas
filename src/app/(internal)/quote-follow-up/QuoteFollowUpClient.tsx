'use client'
/**
 * Quote Follow-Up: the HOST for the QuoteFollowUpPanel.
 *
 * Owns the data wiring only: fetch the live quote list for the chosen view,
 * reserve the next free quote (so two people never land on the same customer),
 * persist each outcome, and advance. The panel owns everything the operator sees
 * and chooses.
 *
 * Views (the three buttons across the top):
 *   My quotes   my own quotes. The default.
 *   Unassigned  quotes nobody owns. Where a producer goes when theirs are done,
 *               and where support staff go to help without picking a person.
 *   Assigned    quotes a teammate owns, narrowed with "Whose" to one person, e.g.
 *               Dulce helping Tyler, or Ashley covering for Lucas.
 *
 * Coordination reuses the shared work-reservation lease (a soft, self-expiring
 * hint that changes no business record). Skip pushes a quote to the back of this
 * session's order; it is not recorded anywhere.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import {
  ContextLabel,
  SearchSelect,
  StatusPanel,
  TaskShell,
  WorkCompleteState,
  WorkflowButton,
  type SearchSelectOption,
} from '@/components/workflow'
import { formatPhoneDisplay } from '@/lib/contact-input'
import { localDateIn, shortDate } from './format'
import { cn } from '@/lib/utils'
import { useWorkReservation } from '@/lib/reservations/useWorkReservation'
import type {
  QuoteCounts,
  QuoteItem,
  QuoteOwnerCount,
  QuoteScope,
  QuoteTeamMember,
} from '@/lib/quote-follow-up/worklist'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import { OwnerBar, QuoteFollowUpPanel, type QuoteCallSelection, type ReachedPayload } from './QuoteFollowUpPanel'
import { QuoteInfoColumn } from './QuoteInfoColumn'
import { QuoteHistoryColumn } from './QuoteHistoryColumn'

type View = { scope: QuoteScope; ownerId: string | null }

type Loaded = {
  view: View
  items: QuoteItem[]
  counts: QuoteCounts
  owners: QuoteOwnerCount[]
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
  const viewRef = useRef<View | null>(null)
  // The history note (edited in the history column, saved with the call), the
  // panel's live choice, and the contact card's pending edit preview.
  const [note, setNote] = useState('')
  const [selection, setSelection] = useState<QuoteCallSelection | null>(null)
  const [contactPreview, setContactPreview] = useState<NextHistoryEntryPreview | null>(null)

  // Set when the operator opened a quote a teammate currently has open.
  const [heldByOther, setHeldByOther] = useState(false)

  const { reserveNext, reserveOne, release } = useWorkReservation({
    activity: 'quote_follow_up',
    subjectType: 'customer',
  })

  const fetchList = useCallback(async (view: View | null): Promise<Loaded | null> => {
    try {
      const qs = new URLSearchParams()
      if (view) {
        qs.set('scope', view.scope)
        if (view.scope === 'assigned' && view.ownerId) qs.set('owner', view.ownerId)
      }
      const res = await fetch(`/api/quote-follow-up${qs.size ? `?${qs}` : ''}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setLoadError(json?.error ?? 'Could not load the quotes.')
        return null
      }
      const loaded: Loaded = {
        view: { scope: json.data.scope as QuoteScope, ownerId: (json.data.owner_id as string | null) ?? null },
        items: json.data.items as QuoteItem[],
        counts: json.data.counts as QuoteCounts,
        owners: (json.data.owners ?? []) as QuoteOwnerCount[],
        team: (json.data.team ?? []) as QuoteTeamMember[],
        producerId: json.data.producer_id as string,
      }
      viewRef.current = loaded.view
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
        setHeldByOther(false)
        setAllHeld(!item)
      } catch {
        setCurrentId(null)
        setAllHeld(false)
        setLoadError('Could not reserve a quote to work. Try again.')
      }
    },
    [reserveNext],
  )

  // Open: load the default view, then land on the first free quote.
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

  const switchView = useCallback(
    async (view: View) => {
      const cur = viewRef.current
      if (cur && cur.scope === view.scope && cur.ownerId === view.ownerId) return
      setActionError(null)
      await release()
      const fresh = new Set<string>()
      setHandled(fresh)
      setSkipOrder([])
      setWorkedCount(0)
      const loaded = await fetchList(view)
      if (loaded) await pickNext(orderItems(loaded.items, fresh, []))
    },
    [fetchList, pickNext, orderItems, release],
  )

  const current = useMemo(
    () => data?.items.find((i) => i.case_id === currentId) ?? null,
    [data, currentId],
  )

  /** Open one quote picked from the search. A deliberate pick is never blocked:
   * if a teammate has it open, it still opens, with a heads-up. */
  async function openPicked(caseId: string) {
    if (!data || caseId === currentId) return
    const item = data.items.find((i) => i.case_id === caseId)
    if (!item) return
    setActionError(null)
    await release()
    const mine = await reserveOne(item.customer_id)
    setHeldByOther(!mine)
    setAllHeld(false)
    setCurrentId(caseId)
  }

  // A new quote starts with a clean note and no choice.
  useEffect(() => {
    setNote('')
    setSelection(null)
    setContactPreview(null)
  }, [currentId])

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
    const loaded = await fetchList(viewRef.current)
    if (loaded) await pickNext(orderItems(loaded.items, nextHandled, skipOrder))
  }

  /**
   * Take the quote or hand it to a teammate.
   *   - Taking it yourself keeps you on it, even when that moves it out of the
   *     current view (taking an unassigned quote): you took it to work it.
   *   - Handing it to someone else stays on it if it is still in this view, and
   *     otherwise moves on to the next quote.
   */
  async function onAssign(producerId: string) {
    if (!current || !data) return
    const before = current
    setBusy(true)
    setActionError(null)
    try {
      const ok = await post(before.case_id, {
        action: 'assign',
        producer_id: producerId,
        expected_owner_id: before.owner_id,
      })
      const loaded = await fetchList(viewRef.current)
      if (!ok || !loaded) return
      if (loaded.items.some((i) => i.case_id === before.case_id)) return
      if (producerId === loaded.producerId) {
        const me = loaded.team.find((m) => m.id === producerId)
        const mine: QuoteItem = { ...before, ownership: 'mine', owner_id: producerId, owner_name: me?.name ?? null }
        setData({ ...loaded, items: [mine, ...loaded.items] })
        return
      }
      await release()
      await pickNext(orderItems(loaded.items, handled, skipOrder))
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
    const loaded = await fetchList(viewRef.current)
    if (loaded) await pickNext(orderItems(loaded.items, handled, nextSkips))
  }

  async function checkAgain() {
    setHandled(new Set())
    setSkipOrder([])
    setWorkedCount(0)
    setLoading(true)
    const loaded = await fetchList(viewRef.current)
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

  const { view, counts, owners } = data
  const position = current ? data.items.findIndex((i) => i.case_id === current.case_id) + 1 : 0
  const whose = view.ownerId ? owners.find((o) => o.id === view.ownerId)?.name ?? 'this person' : null
  const emptyTitle =
    view.scope === 'mine'
      ? 'No quotes of yours left to follow up.'
      : view.scope === 'unassigned'
        ? 'No unassigned quotes left.'
        : whose
          ? `No quotes of ${whose}'s left to follow up.`
          : 'No assigned quotes left to follow up.'

  // The "Who to call" box: pick the view, narrow by owner, find a quote, and
  // see / change who owns the open one. It heads the left (action) column, so the
  // information and history columns start at the top of the screen.
  const finder = (
    <section className="space-y-3 rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow">
      <ContextLabel>Who to call</ContextLabel>
      <QuoteViewBar
        view={view}
        counts={counts}
        owners={owners}
        busy={busy}
        onChange={(v) => void switchView(v)}
      />
      {data.items.length > 0 && (
        <>
          <SearchSelect
            id="qfu-find"
            label="Find a quote"
            options={quoteOptions(data.items)}
            value={currentId}
            onSelect={(id) => void openPicked(id)}
            placeholder={`Search or pick from ${data.items.length} ${data.items.length === 1 ? 'quote' : 'quotes'}`}
            searchPlaceholder="Name, phone, email, agency, LSP…"
            emptyText="No quote in this view matches. Try another view."
            disabled={busy}
          />
          <p className="text-sm text-ink-supporting">
            {position > 0 ? `Quote ${position} of ${data.items.length}. ` : ''}
            Most overdue follow-up first.
          </p>
        </>
      )}
      {heldByOther && current && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A teammate has this quote open right now. Check with them before you call.
        </p>
      )}
      {current && (
        <OwnerBar
          item={current}
          team={data.team}
          myProducerId={data.producerId}
          busy={busy}
          onAssign={(pid) => void onAssign(pid)}
        />
      )}
    </section>
  )

  if (current) {
    return (
      <div className="space-y-4">
        {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}
        <TaskShell
          header={null}
          columns="even"
          action={
            <>
              {finder}
              <QuoteFollowUpPanel
                key={current.case_id}
                item={current}
                team={data.team}
                myProducerId={data.producerId}
                busy={busy}
                errorText={actionError}
                note={note}
                onSelectionChange={setSelection}
                onReached={(p) => void onReached(p)}
                onNotReached={(n, lsp) => void onNotReached(n, lsp)}
                onSkip={() => void onSkip()}
              />
            </>
          }
          context={<QuoteInfoColumn key={current.case_id} item={current} onContactPreviewChange={setContactPreview} />}
          history={
            <QuoteHistoryColumn
              key={current.case_id}
              item={current}
              selection={selection}
              contactPreview={contactPreview}
              note={note}
              onNoteChange={setNote}
              busy={busy}
            />
          }
        />
      </div>
    )
  }

  // No quote open: the same box, with the finish line beneath it.
  return (
    <div className="max-w-2xl space-y-4">
      {finder}
      {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}
      {allHeld ? (
        <WorkCompleteState
          title="Teammates are working the rest."
          body="Every quote left in this view is open with someone else right now."
          onCheckAgain={() => void checkAgain()}
          footerIcon={ClipboardList}
          footerLabel="Quote follow-up"
        />
      ) : (
        <div className="space-y-3">
          <WorkCompleteState
            done={workedCount > 0}
            title={emptyTitle}
            body={
              workedCount > 0
                ? `You followed up on ${workedCount} ${workedCount === 1 ? 'quote' : 'quotes'}.`
                : 'Nothing is waiting in this view right now.'
            }
            onCheckAgain={() => void checkAgain()}
            footerIcon={ClipboardList}
            footerLabel="Quote follow-up"
          />
          {view.scope !== 'unassigned' && counts.unowned > 0 && (
            <>
              <StatusPanel tone="empty">
                {counts.unowned} {counts.unowned === 1 ? 'quote has' : 'quotes have'} no owner. You can take
                them if you want to help.
              </StatusPanel>
              <WorkflowButton
                className="w-full justify-center"
                onClick={() => void switchView({ scope: 'unassigned', ownerId: null })}
              >
                See unassigned quotes
              </WorkflowButton>
            </>
          )}
        </div>
      )}
    </div>
  )
}
/**
 * The view selector: My quotes, Unassigned, Assigned, each with its count, and,
 * under Assigned, "Whose" to narrow to one teammate's quotes.
 */
function QuoteViewBar({
  view,
  counts,
  owners,
  busy,
  onChange,
}: {
  view: View
  counts: QuoteCounts
  owners: QuoteOwnerCount[]
  busy: boolean
  onChange: (v: View) => void
}) {
  const buttons: { scope: QuoteScope; label: string; count: number }[] = [
    { scope: 'mine', label: 'My quotes', count: counts.mine },
    { scope: 'unassigned', label: 'Unassigned', count: counts.unowned },
    { scope: 'assigned', label: 'Assigned', count: counts.other },
  ]
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {buttons.map((b) => (
          <WorkflowButton
            key={b.scope}
            selected={view.scope === b.scope}
            disabled={busy}
            size="sm"
            className="w-full justify-center whitespace-normal leading-tight"
            onClick={() => onChange({ scope: b.scope, ownerId: null })}
          >
            {b.label} ({b.count})
          </WorkflowButton>
        ))}
      </div>
      {view.scope === 'assigned' && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="qfu-whose" className="text-sm font-medium text-ink-secondary">
            Whose
          </label>
          <select
            id="qfu-whose"
            value={view.ownerId ?? ''}
            disabled={busy}
            onChange={(e) => onChange({ scope: 'assigned', ownerId: e.target.value || null })}
            className={cn(
              'rounded-lg border border-surface-border-strong px-2.5 py-1.5 text-base text-ink',
              'focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash',
            )}
          >
            <option value="">Everyone ({counts.other})</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.count})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}

/** The quote list as search options: name on top; owner, stage and due date
 * below; phone, email, agency, LSP and carrier searchable but hidden. */
function quoteOptions(items: QuoteItem[]): SearchSelectOption[] {
  const today = localDateIn(0)
  return items.map((i) => {
    const owner =
      i.ownership === 'mine' ? 'Yours' : i.ownership === 'unowned' ? 'No owner' : i.owner_name ?? 'A teammate'
    const due = i.follow_up_date
      ? i.follow_up_date < today
        ? `Due ${shortDate(i.follow_up_date)} (overdue)`
        : i.follow_up_date === today
          ? 'Due today'
          : `Next ${shortDate(i.follow_up_date)}`
      : 'No follow-up date'
    const phoneDigits = (i.phone ?? '').replace(/\D/g, '')
    return {
      value: i.case_id,
      label: i.customer_name,
      detail: [owner, i.stage_label, due].filter(Boolean).join(' · '),
      keywords: [
        phoneDigits,
        i.phone ? formatPhoneDisplay(i.phone) : '',
        i.email ?? '',
        i.agency_name ?? '',
        i.lsp_name ?? '',
        i.quote.carrier ?? '',
      ].filter(Boolean),
    }
  })
}