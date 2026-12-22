'use client'
/**
 * Triage: the HOST for the TriageCallPanel.
 *
 * Owns the data wiring only: fetch the live list, reserve the next free referral
 * (so two people never land on the same customer), persist each outcome, and
 * advance. The panel owns everything the operator sees and chooses; it books an
 * appointment itself, and this host records what the call meant for the referral.
 *
 * It is one shared queue. Nobody owns a referral; the work reservation (a soft,
 * self-expiring hint that changes no business record) keeps teammates apart.
 * Skip pushes a referral to the back of this session's order; it is not recorded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Inbox } from 'lucide-react'
import {
  ContextLabel,
  SearchSelect,
  TaskShell,
  WorkCompleteState,
  WorkflowButton,
  type FollowUpTouches,
  type SearchSelectOption,
} from '@/components/workflow'
import { formatPhoneDisplay } from '@/lib/contact-input'
import { SCRIPTS, TEMPLATES, TOPIC_MAP, interpolate } from '@/lib/templates'
import { customerEmail } from '@/lib/email/prepared-email'
import { useWorkReservation } from '@/lib/reservations/useWorkReservation'
import type { TriageItem, TriageTeamMember } from '@/lib/triage/worklist'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import { TriageCallPanel, type TriageNotReached, type TriageReached, type TriageSelection } from './TriageCallPanel'
import { TriageInfoColumn } from './TriageInfoColumn'
import { TriageHistoryColumn } from './TriageHistoryColumn'

type Caller = { first_name: string | null; callback_phone: string | null }
type View = 'due' | 'later'

function inView(items: TriageItem[], view: View): TriageItem[] {
  return items.filter((i) => (view === 'due' ? i.due : !i.due))
}

type Loaded = {
  items: TriageItem[]
  team: TriageTeamMember[]
  quoters: TriageTeamMember[]
  declineReasons: { id: string; label: string }[]
  producerId: string
  caller: Caller
}

/** The voicemail, text and email for a call that does not connect, filled in with
 * the customer's first name, the caller's name, the LSP and the office number. */
function followUpTouchesFor(item: TriageItem, caller: Caller): FollowUpTouches {
  const lspFirst = item.lsp_first_name ?? 'your agent'
  const vars = {
    first_name: item.first_name ?? 'there',
    sender_name: caller.first_name ?? 'our office',
    lsp_first_name: lspFirst,
    lsp_name: item.lsp_name ?? 'your agent',
    topic: TOPIC_MAP[item.lead_source ?? ''] ?? 'life insurance',
    phone: caller.callback_phone ? formatPhoneDisplay(caller.callback_phone) : '',
  }
  return {
    voicemailScript: interpolate(SCRIPTS.voicemail.body, vars),
    canVoicemail: !!caller.callback_phone,
    textScript: interpolate(SCRIPTS.post_voicemail_text.body, vars),
    canText: item.can_text,
    textOptedOut: item.sms_opt_out,
    email: customerEmail({
      to: item.email,
      copies: item.email_copies,
      subject: interpolate(TEMPLATES.welcome.subject, vars),
      body: interpolate(TEMPLATES.welcome.body, vars),
    }),
    canEmail: item.can_email,
  }
}

export function TriageQueueClient({ initialCaseId = null }: { initialCaseId?: string | null }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [handled, setHandled] = useState<Set<string>>(new Set())
  const [skipOrder, setSkipOrder] = useState<string[]>([])
  const [workedCount, setWorkedCount] = useState(0)
  const [allHeld, setAllHeld] = useState(false)
  const [heldByOther, setHeldByOther] = useState(false)
  const [note, setNote] = useState('')
  const [selection, setSelection] = useState<TriageSelection | null>(null)
  const [contactPreview, setContactPreview] = useState<NextHistoryEntryPreview | null>(null)
  // Which referrals the screen works through: those due now, or those waiting for
  // a retry date (opened early to try again before that day).
  const [view, setView] = useState<View>('due')
  const viewRef = useRef<View>('due')

  const { reserveNext, reserveOne, release } = useWorkReservation({
    activity: 'triage',
    subjectType: 'customer',
  })

  const fetchList = useCallback(async (): Promise<Loaded | null> => {
    try {
      const res = await fetch('/api/triage-queue', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setLoadError(json?.error ?? 'Could not load the triage list.')
        return null
      }
      const loaded: Loaded = {
        items: json.data.items as TriageItem[],
        team: (json.data.team ?? []) as TriageTeamMember[],
        quoters: (json.data.quoters ?? []) as TriageTeamMember[],
        declineReasons: (json.data.decline_reasons ?? []) as { id: string; label: string }[],
        producerId: json.data.producer_id as string,
        caller: (json.data.caller ?? { first_name: null, callback_phone: null }) as Caller,
      }
      setData(loaded)
      setLoadError(null)
      return loaded
    } catch {
      setLoadError('Could not reach the server to load the list.')
      return null
    }
  }, [])

  /** Items still to work this session, un-skipped first, skipped at the back in
   * the order they were skipped. */
  const orderItems = useCallback((items: TriageItem[], handledSet: Set<string>, skips: string[]): TriageItem[] => {
    const remaining = items.filter((i) => !handledSet.has(i.case_id))
    if (skips.length === 0) return remaining
    const idx = new Map(skips.map((k, n) => [k, n]))
    const fresh = remaining.filter((i) => !idx.has(i.case_id))
    const skipped = remaining
      .filter((i) => idx.has(i.case_id))
      .sort((a, b) => (idx.get(a.case_id) ?? 0) - (idx.get(b.case_id) ?? 0))
    return [...fresh, ...skipped]
  }, [])

  /** Reserve and open the first free referral in the ordered list. */
  const pickNext = useCallback(
    async (ordered: TriageItem[]) => {
      if (ordered.length === 0) {
        setCurrentId(null)
        setAllHeld(false)
        return
      }
      try {
        const customerIds = Array.from(new Set(ordered.map((i) => i.customer_id)))
        const reserved = await reserveNext(customerIds)
        const item = reserved ? (ordered.find((i) => i.customer_id === reserved) ?? null) : null
        setCurrentId(item?.case_id ?? null)
        setHeldByOther(false)
        setAllHeld(!item)
      } catch {
        setCurrentId(null)
        setAllHeld(false)
        setLoadError('Could not reserve a referral to work. Try again.')
      }
    },
    [reserveNext],
  )

  // Open: load the list, then land on the first free referral.
  const openedRef = useRef(false)
  useEffect(() => {
    if (openedRef.current) return
    openedRef.current = true
    void (async () => {
      const loaded = await fetchList()
      setLoading(false)
      if (!loaded) return
      // A deep link opens that referral first, if it is on the list.
      const linked = initialCaseId ? loaded.items.find((i) => i.case_id === initialCaseId) : null
      if (linked) {
        const v: View = linked.due ? 'due' : 'later'
        viewRef.current = v
        setView(v)
        const mine = await reserveOne(linked.customer_id)
        setHeldByOther(!mine)
        setCurrentId(linked.case_id)
        return
      }
      await pickNext(orderItems(inView(loaded.items, 'due'), new Set(), []))
    })()
  }, [fetchList, pickNext, orderItems, initialCaseId, reserveOne])

  /** Switch between due now and trying again later: a fresh session in that view. */
  async function switchView(next: View) {
    if (next === viewRef.current || !data) return
    viewRef.current = next
    setView(next)
    setActionError(null)
    await release()
    const fresh = new Set<string>()
    setHandled(fresh)
    setSkipOrder([])
    setWorkedCount(0)
    const loaded = await fetchList()
    if (loaded) await pickNext(orderItems(inView(loaded.items, next), fresh, []))
  }

  const current = useMemo(() => data?.items.find((i) => i.case_id === currentId) ?? null, [data, currentId])

  /** Open one referral picked from the search. A deliberate pick is never
   * blocked: if a teammate has it open, it still opens, with a heads-up. */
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

  // A new referral starts with a clean note and no choice.
  useEffect(() => {
    setNote('')
    setSelection(null)
    setContactPreview(null)
  }, [currentId])

  async function post(caseId: string, body: Record<string, unknown>): Promise<boolean> {
    const res = await fetch(`/api/triage-queue/${caseId}`, {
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
    const loaded = await fetchList()
    if (loaded) await pickNext(orderItems(inView(loaded.items, viewRef.current), nextHandled, skipOrder))
  }

  async function record(body: Record<string, unknown>) {
    if (!current) return
    setBusy(true)
    setActionError(null)
    try {
      const ok = await post(current.case_id, body)
      if (!ok) return
      await finishCurrent(current.case_id)
    } catch {
      setActionError('Could not reach the server to record the call.')
    } finally {
      setBusy(false)
    }
  }

  function onReached(r: TriageReached) {
    if (r.kind === 'appointment') {
      return void record({
        action: 'appointment',
        appointment_id: r.booked.appointmentId,
        date: r.booked.date,
        clock: r.booked.clock,
        with_id: r.booked.withId,
        with_name: r.booked.withName,
        note: r.note,
      })
    }
    if (r.kind === 'quote_request') {
      return void record({ action: 'quote_request', producer_id: r.producerId, follow_up_date: r.followUpDate, note: r.note })
    }
    if (r.kind === 'declined') return void record({ action: 'declined', lost_reason_id: r.lostReasonId, note: r.note })
    if (r.kind === 'later') return void record({ action: 'later', date: r.date, note: r.note })
    return void record({ action: 'other_service', note: r.note })
  }

  function onNotReached(a: TriageNotReached) {
    void record({
      action: 'not_reached',
      note: a.note,
      voicemail: a.voicemail,
      text: a.text,
      email: a.email,
      bad_number: a.badNumber,
      send_to_lsp: a.sendToLsp,
    })
  }

  async function onSkip() {
    if (!current) return
    const nextSkips = [...skipOrder.filter((k) => k !== current.case_id), current.case_id]
    setSkipOrder(nextSkips)
    setActionError(null)
    await release()
    const loaded = await fetchList()
    if (loaded) await pickNext(orderItems(inView(loaded.items, viewRef.current), handled, nextSkips))
  }

  async function checkAgain() {
    setHandled(new Set())
    setSkipOrder([])
    setWorkedCount(0)
    setLoading(true)
    const loaded = await fetchList()
    setLoading(false)
    if (loaded) await pickNext(orderItems(inView(loaded.items, viewRef.current), new Set(), []))
  }

  if (loading) return <p className="text-base text-ink-supporting">Loading…</p>

  if (loadError && !data) {
    return (
      <div className="space-y-3">
        <p className="text-base text-status-missing-strong">{loadError}</p>
        <WorkflowButton onClick={() => void checkAgain()}>Try again</WorkflowButton>
      </div>
    )
  }
  if (!data) return null

  const visible = inView(data.items, view)
  const dueCount = data.items.filter((i) => i.due).length
  const laterCount = data.items.length - dueCount
  const position = current ? visible.findIndex((i) => i.case_id === current.case_id) + 1 : 0

  const finder = (
    <section className="space-y-3 rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow">
      <ContextLabel>Who to call</ContextLabel>
      <div className="grid grid-cols-2 gap-2">
        <WorkflowButton
          size="sm"
          selected={view === 'due'}
          disabled={busy}
          className="w-full justify-center whitespace-normal leading-tight"
          onClick={() => void switchView('due')}
        >
          Due now ({dueCount})
        </WorkflowButton>
        <WorkflowButton
          size="sm"
          selected={view === 'later'}
          disabled={busy}
          className="w-full justify-center whitespace-normal leading-tight"
          onClick={() => void switchView('later')}
        >
          Trying again later ({laterCount})
        </WorkflowButton>
      </div>
      {visible.length > 0 && (
        <>
          <SearchSelect
            id="triage-find"
            label="Find a referral"
            options={referralOptions(visible)}
            value={currentId}
            onSelect={(id) => void openPicked(id)}
            placeholder={`Search or pick from ${visible.length} ${visible.length === 1 ? 'referral' : 'referrals'}`}
            searchPlaceholder="Name, phone, email, agency…"
            emptyText="Nobody on the list matches."
            disabled={busy}
          />
          <p className="text-sm text-ink-supporting">
            {position > 0 ? `Referral ${position} of ${visible.length}. ` : ''}
            {view === 'due' ? 'Hot leads first, then the longest waiting.' : 'Soonest call-back date first. You can call any of them early.'}
          </p>
        </>
      )}
      {heldByOther && current && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A teammate has this referral open right now. Check with them before you call.
        </p>
      )}
    </section>
  )

  if (current) {
    return (
      <div className="space-y-4">
        {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}
        <TaskShell
          header={null}
          columns="wide-context"
          action={
            <>
              {finder}
              <TriageCallPanel
                key={current.case_id}
                item={current}
                team={data.team}
                quoters={data.quoters}
                declineReasons={data.declineReasons}
                myProducerId={data.producerId}
                followUp={followUpTouchesFor(current, data.caller)}
                busy={busy}
                errorText={actionError}
                note={note}
                onSelectionChange={setSelection}
                onReached={onReached}
                onNotReached={onNotReached}
                onSkip={() => void onSkip()}
              />
            </>
          }
          context={<TriageInfoColumn key={current.case_id} item={current} onContactPreviewChange={setContactPreview} />}
          history={
            <TriageHistoryColumn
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

  // Nobody open: the finish line.
  return (
    <div className="max-w-2xl space-y-4">
      {finder}
      {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}
      {allHeld ? (
        <WorkCompleteState
          title="Teammates are working the rest."
          body="Everyone left on the list is open with someone else right now."
          onCheckAgain={() => void checkAgain()}
          footerIcon={Inbox}
          footerLabel="Triage"
        />
      ) : (
        <WorkCompleteState
          done={workedCount > 0}
          title={view === 'due' ? 'Nobody due to triage right now.' : 'Nobody waiting for a call-back date.'}
          body={
            [
              workedCount > 0 ? `You worked ${workedCount} ${workedCount === 1 ? 'referral' : 'referrals'}.` : null,
              view === 'due' && laterCount > 0
                ? `${laterCount} ${laterCount === 1 ? 'referral is' : 'referrals are'} waiting for a call-back date. Open Trying again later to call early.`
                : null,
              view === 'later' && dueCount > 0
                ? `${dueCount} ${dueCount === 1 ? 'referral is' : 'referrals are'} due now.`
                : null,
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
          onCheckAgain={() => void checkAgain()}
          footerIcon={Inbox}
          footerLabel="Triage"
        />
      )}
    </div>
  )
}

/** 'YYYY-MM-DD' to "Mon, Dec 21" with no time-zone shift. */
function shortDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** The list as search options: name on top, how long they have waited below;
 * phone and email searchable but hidden. */
function referralOptions(items: TriageItem[]): SearchSelectOption[] {
  return items.map((i) => {
    const phoneDigits = (i.phone ?? '').replace(/\D/g, '')
    return {
      value: i.case_id,
      label: i.customer_name,
      detail: [
        i.is_hot ? 'Hot' : null,
        i.days_waiting === 0 ? 'Today' : `${i.days_waiting}d`,
        i.attempts === 0 ? 'Not tried yet' : `${i.attempts} tried`,
        !i.due && i.follow_up_date ? `Call back ${shortDay(i.follow_up_date)}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      keywords: [phoneDigits, i.phone ? formatPhoneDisplay(i.phone) : '', i.email ?? '', i.agency_name ?? '', i.lsp_name ?? ''].filter(Boolean),
    }
  })
}
