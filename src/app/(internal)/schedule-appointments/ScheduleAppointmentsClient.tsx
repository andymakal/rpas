'use client'

/**
 * Schedule Appointments: the HOST for the ScheduleAppointmentPanel.
 *
 * Owns the data wiring only: fetch the live list, reserve the next free customer
 * (so two people never land on the same one), persist each outcome, and advance.
 * The panel owns everything the operator sees and chooses; it books the
 * appointment itself, and this host records what the call meant for the work.
 *
 * It is one shared queue. Nobody owns a customer; the work reservation (a soft,
 * self-expiring hint that changes no business record) keeps teammates apart.
 * Skip pushes a customer to the back of this session's order; it is not recorded.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import {
  ContextLabel,
  ScheduleAppointmentPanel,
  SearchSelect,
  TaskShell,
  WorkCompleteState,
  WorkflowButton,
  type BookedAppointment,
  type FollowUpTouches,
  type NotReachedAttempt,
  type ScheduleSelection,
  type SearchSelectOption,
} from '@/components/workflow'
import { formatPhoneDisplay } from '@/lib/contact-input'
import { REVIEW_SCHEDULING_SCRIPTS, interpolate } from '@/lib/templates'
import { customerEmail } from '@/lib/email/prepared-email'
import { reviewSchedulingCallGuide } from '@/lib/call-guides/review-scheduling'
import { useWorkReservation } from '@/lib/reservations/useWorkReservation'
import type { AppointmentRequest, RequestTeamMember } from '@/lib/appointments/requests'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import { ScheduleInfoColumn } from './ScheduleInfoColumn'
import { ScheduleHistoryColumn } from './ScheduleHistoryColumn'

type Caller = { first_name: string | null; callback_phone: string | null }

type Loaded = {
  items: AppointmentRequest[]
  heldCount: number
  team: RequestTeamMember[]
  producerId: string
  caller: Caller
}

/** The voicemail, text and email for a call that does not connect, filled in
 * with the customer's first name, the caller's name and the office number. */
function followUpTouchesFor(req: AppointmentRequest, caller: Caller): FollowUpTouches {
  const vars = {
    first_name: req.first_name ?? 'there',
    sender_name: caller.first_name ?? 'our office',
    phone: caller.callback_phone ? formatPhoneDisplay(caller.callback_phone) : '',
  }
  const s = REVIEW_SCHEDULING_SCRIPTS
  return {
    voicemailScript: interpolate(s.voicemail.body, vars),
    canVoicemail: !!caller.callback_phone,
    textScript: interpolate(s.hearsay_text.body, vars),
    canText: req.can_text,
    textOptedOut: req.sms_opt_out,
    email: customerEmail({
      to: req.email,
      copies: req.email_copies,
      subject: s.follow_up_email.subject,
      body: interpolate(s.follow_up_email.body, vars),
    }),
    canEmail: req.can_email,
  }
}

export function ScheduleAppointmentsClient({ initialCustomerId = null }: { initialCustomerId?: string | null }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [currentKey, setCurrentKey] = useState<string | null>(null)
  const [handled, setHandled] = useState<Set<string>>(new Set())
  const [skipOrder, setSkipOrder] = useState<string[]>([])
  const [workedCount, setWorkedCount] = useState(0)
  const [allHeld, setAllHeld] = useState(false)
  const [heldByOther, setHeldByOther] = useState(false)
  const [note, setNote] = useState('')
  const [selection, setSelection] = useState<ScheduleSelection | null>(null)
  const [contactPreview, setContactPreview] = useState<NextHistoryEntryPreview | null>(null)

  const { reserveNext, reserveOne, release } = useWorkReservation({
    activity: 'schedule_appointment',
    subjectType: 'customer',
  })

  const fetchList = useCallback(async (): Promise<Loaded | null> => {
    try {
      const res = await fetch('/api/schedule-appointments', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setLoadError(json?.error ?? 'Could not load the appointments to schedule.')
        return null
      }
      const loaded: Loaded = {
        items: json.data.items as AppointmentRequest[],
        heldCount: (json.data.heldCount ?? 0) as number,
        team: (json.data.team ?? []) as RequestTeamMember[],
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
  const orderItems = useCallback(
    (items: AppointmentRequest[], handledSet: Set<string>, skips: string[]): AppointmentRequest[] => {
      const remaining = items.filter((i) => !handledSet.has(i.key))
      if (skips.length === 0) return remaining
      const idx = new Map(skips.map((k, n) => [k, n]))
      const fresh = remaining.filter((i) => !idx.has(i.key))
      const skipped = remaining
        .filter((i) => idx.has(i.key))
        .sort((a, b) => (idx.get(a.key) ?? 0) - (idx.get(b.key) ?? 0))
      return [...fresh, ...skipped]
    },
    [],
  )

  /** Reserve and open the first free customer in the ordered list. */
  const pickNext = useCallback(
    async (ordered: AppointmentRequest[]) => {
      if (ordered.length === 0) {
        setCurrentKey(null)
        setAllHeld(false)
        return
      }
      try {
        const customerIds = Array.from(new Set(ordered.map((i) => i.customer_id)))
        const reserved = await reserveNext(customerIds)
        const item = reserved ? ordered.find((i) => i.customer_id === reserved) ?? null : null
        setCurrentKey(item?.key ?? null)
        setHeldByOther(false)
        setAllHeld(!item)
      } catch {
        setCurrentKey(null)
        setAllHeld(false)
        setLoadError('Could not reserve a customer to call. Try again.')
      }
    },
    [reserveNext],
  )

  // Open: load the list, then land on the first free customer.
  const openedRef = useRef(false)
  useEffect(() => {
    if (openedRef.current) return
    openedRef.current = true
    void (async () => {
      const loaded = await fetchList()
      setLoading(false)
      if (!loaded) return
      // A deep link opens that customer first, if they are on the list.
      const linked = initialCustomerId ? loaded.items.find((i) => i.customer_id === initialCustomerId) : null
      if (linked) {
        const mine = await reserveOne(linked.customer_id)
        setHeldByOther(!mine)
        setCurrentKey(linked.key)
        return
      }
      await pickNext(orderItems(loaded.items, new Set(), []))
    })()
  }, [fetchList, pickNext, orderItems, initialCustomerId, reserveOne])

  const current = useMemo(
    () => data?.items.find((i) => i.key === currentKey) ?? null,
    [data, currentKey],
  )

  /** Open one customer picked from the search. A deliberate pick is never
   * blocked: if a teammate has them open, they still open, with a heads-up. */
  async function openPicked(key: string) {
    if (!data || key === currentKey) return
    const item = data.items.find((i) => i.key === key)
    if (!item) return
    setActionError(null)
    await release()
    const mine = await reserveOne(item.customer_id)
    setHeldByOther(!mine)
    setAllHeld(false)
    setCurrentKey(key)
  }

  // A new customer starts with a clean note and no choice.
  useEffect(() => {
    setNote('')
    setSelection(null)
    setContactPreview(null)
  }, [currentKey])

  async function post(req: AppointmentRequest, body: Record<string, unknown>): Promise<boolean> {
    const res = await fetch(`/api/schedule-appointments/${req.source_type}/${req.source_id}`, {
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
  async function finishCurrent(key: string) {
    const nextHandled = new Set(handled)
    nextHandled.add(key)
    setHandled(nextHandled)
    setWorkedCount((n) => n + 1)
    await release()
    const loaded = await fetchList()
    if (loaded) await pickNext(orderItems(loaded.items, nextHandled, skipOrder))
  }

  async function record(body: Record<string, unknown>) {
    if (!current) return
    setBusy(true)
    setActionError(null)
    try {
      const ok = await post(current, body)
      if (!ok) return
      await finishCurrent(current.key)
    } catch {
      setActionError('Could not reach the server to record the call.')
    } finally {
      setBusy(false)
    }
  }

  const onBooked = (b: BookedAppointment, n: string) =>
    void record({
      action: 'booked',
      appointment_id: b.appointmentId,
      date: b.date,
      clock: b.clock,
      with_name: b.withName,
      note: n,
    })

  async function onSkip() {
    if (!current) return
    const nextSkips = [...skipOrder.filter((k) => k !== current.key), current.key]
    setSkipOrder(nextSkips)
    setActionError(null)
    await release()
    const loaded = await fetchList()
    if (loaded) await pickNext(orderItems(loaded.items, handled, nextSkips))
  }

  async function checkAgain() {
    setHandled(new Set())
    setSkipOrder([])
    setWorkedCount(0)
    setLoading(true)
    const loaded = await fetchList()
    setLoading(false)
    if (loaded) await pickNext(orderItems(loaded.items, new Set(), []))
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

  const position = current ? data.items.findIndex((i) => i.key === current.key) + 1 : 0

  const finder = (
    <section className="space-y-3 rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow">
      <ContextLabel>Who to call</ContextLabel>
      {data.items.length > 0 && (
        <>
          <SearchSelect
            id="sched-find"
            label="Find a customer"
            options={requestOptions(data.items)}
            value={currentKey}
            onSelect={(key) => void openPicked(key)}
            placeholder={`Search or pick from ${data.items.length} ${data.items.length === 1 ? 'customer' : 'customers'}`}
            searchPlaceholder="Name, phone, email…"
            emptyText="Nobody on the list matches."
            disabled={busy}
          />
          <p className="text-sm text-ink-supporting">
            {position > 0 ? `Customer ${position} of ${data.items.length}. ` : ''}
            Waiting longest first.
          </p>
        </>
      )}
      {data.heldCount > 0 && (
        <p className="text-sm text-ink-supporting">
          {data.heldCount} {data.heldCount === 1 ? 'customer is' : 'customers are'} waiting for a call-back date
          and will return to this list on that day.
        </p>
      )}
      {heldByOther && current && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A teammate has this customer open right now. Check with them before you call.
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
          columns="even"
          action={
            <>
              {finder}
              <ScheduleAppointmentPanel
                key={current.key}
                customerId={current.customer_id}
                heading={`Set the ${current.purpose_label} appointment`}
                explanation={`${current.customer_name} is a candidate for a ${current.purpose_label}. Call and set a time for the review. If they don't want a review, record that and the producer will decide what's next.`}
                contextLabel={`Schedule ${current.purpose_label}`}
                reason={current.reason}
                phone={current.phone ? formatPhoneDisplay(current.phone) : null}
                team={data.team}
                defaultWithId={current.default_with_id ?? ''}
                defaultDurationMinutes={current.default_duration_minutes}
                myProducerId={data.producerId}
                customerZoneLabel={current.customer_zone_label}
                source={{ type: current.source_type, id: current.source_id }}
                appointmentTitle={`${current.purpose_label}: ${current.customer_name}`}
                declineLabel="Doesn't want a review"
                busy={busy}
                errorText={actionError}
                note={note}
                onSelectionChange={setSelection}
                onBooked={onBooked}
                onCallLater={(date, n) => void record({ action: 'call_later', date, note: n })}
                followUp={followUpTouchesFor(current, data.caller)}
                callGuide={reviewSchedulingCallGuide({
                  first_name: current.first_name ?? 'there',
                  sender_name: data.caller.first_name ?? 'our office',
                })}
                onNotReached={(a: NotReachedAttempt) =>
                  void record({
                    action: 'not_reached',
                    note: a.note,
                    voicemail: a.voicemail,
                    text: a.text,
                    email: a.email,
                    bad_number: a.badNumber,
                  })
                }
                onDeclined={(n) => void record({ action: 'declined', note: n })}
                onSkip={() => void onSkip()}
              />
            </>
          }
          context={
            <ScheduleInfoColumn key={current.key} request={current} onContactPreviewChange={setContactPreview} />
          }
          history={
            <ScheduleHistoryColumn
              key={current.key}
              request={current}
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
      {loadError && <p className="text-sm text-status-missing-strong">{loadError}</p>}
      {allHeld ? (
        <WorkCompleteState
          title="Teammates are working the rest."
          body="Everyone left on the list is open with someone else right now."
          onCheckAgain={() => void checkAgain()}
          footerIcon={CalendarClock}
          footerLabel="Schedule appointments"
        />
      ) : (
        <WorkCompleteState
          done={workedCount > 0}
          title="Nobody left to schedule."
          body={
            workedCount > 0
              ? `You worked ${workedCount} ${workedCount === 1 ? 'customer' : 'customers'}.${data.heldCount > 0 ? ` ${data.heldCount} more come back on their call-back dates.` : ''}`
              : data.heldCount > 0
                ? `${data.heldCount} ${data.heldCount === 1 ? 'customer comes' : 'customers come'} back on their call-back dates.`
                : 'Nothing is waiting right now.'
          }
          onCheckAgain={() => void checkAgain()}
          footerIcon={CalendarClock}
          footerLabel="Schedule appointments"
        />
      )}
    </div>
  )
}

/** The list as search options: name on top, how long they have waited below;
 * phone and email searchable but hidden. */
function requestOptions(items: AppointmentRequest[]): SearchSelectOption[] {
  return items.map((i) => {
    const phoneDigits = (i.phone ?? '').replace(/\D/g, '')
    return {
      value: i.key,
      label: i.customer_name,
      detail: [i.purpose_label, i.attempts === 0 ? 'Not tried yet' : `${i.attempts} tried`].join(' · '),
      keywords: [phoneDigits, i.phone ? formatPhoneDisplay(i.phone) : '', i.email ?? ''].filter(Boolean),
    }
  })
}
