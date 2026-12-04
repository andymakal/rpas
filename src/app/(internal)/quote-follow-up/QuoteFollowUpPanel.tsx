'use client'
/**
 * QuoteFollowUpPanel: the one-quote working panel for the Quote Follow-Up
 * workbench. Composition of existing Legos; it holds only the operator's pending
 * choice and hands finished intents to the host (QuoteFollowUpClient), which owns
 * fetching, saving, and advancing.
 *
 * Shape (top to bottom): who the quote is for and who owns it, the contact (call,
 * email), the quote and what we know about contact so far, then the call outcome.
 * Reached and Didn't reach are the same two-way choice the other call workbenches
 * use. What follows "Reached" is specific to quotes (still interested, ready to
 * move forward, not interested). "Didn't reach" logs the attempt, and sending the
 * quote back to the LSP is a separate, explicit button: the system never does it
 * on its own.
 */
import { useMemo, useState } from 'react'
import { CalendarPlus, CircleCheck, CircleX, HandHelping, PlayCircle, UserRound, Undo2 } from 'lucide-react'
import {
  ActionPanel,
  BinaryChoice,
  CallButton,
  CallContextCard,
  CallMentorCap,
  ContextLabel,
  CopyField,
  DoneSkipActions,
  HistoryNotesField,
  WorkflowButton,
} from '@/components/workflow'
import { buildHalfHourSlots } from '@/lib/calendar/callback-precision'
import { cn } from '@/lib/utils'
import type { QuoteItem, QuoteTeamMember } from '@/lib/quote-follow-up/worklist'

export type ReachedOutcome = 'interested' | 'move_forward' | 'not_interested'

export interface ReachedPayload {
  outcome: ReachedOutcome
  note: string
  follow_up_date?: string
  /** move_forward only: starting right now, or booking an appointment. */
  start?: 'now' | 'appointment'
  /** Customer-clock date and time, and who it is with (start 'appointment'). */
  appointment?: { date: string; clock: string; producerId: string }
}

const TIME_SLOTS = buildHalfHourSlots()

const OUTCOMES: { value: ReachedOutcome; label: string; help: string }[] = [
  { value: 'interested', label: 'Still interested', help: 'They want more time. Pick the next follow-up date.' },
  { value: 'move_forward', label: 'Ready to move forward', help: 'Start the application now, or set an appointment for it.' },
  { value: 'not_interested', label: 'Not interested', help: 'They are not going ahead. The quote is closed out.' },
]

const fieldCls =
  'rounded-lg border border-surface-border-strong px-2.5 py-1.5 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash'

function localDateIn(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 'YYYY-MM-DD' to "Oct 21, 2026" without a time-zone shift. */
function shortDate(iso: string | null): string | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function daysAgo(iso: string | null): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000))
}

function money(n: number | null): string | null {
  if (n == null) return null
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

const TOUCH_LABEL: Record<string, string> = {
  call: 'Call',
  voicemail: 'Voicemail',
  text: 'Text',
  email: 'Email',
  missed_appointment: 'Missed appointment',
  research: 'Research',
  workflow: 'Workflow',
  postal: 'Mail',
}

/** Why this quote is on the list, in one plain line. */
function reasonLine(item: QuoteItem): string {
  const parts: string[] = []
  const ago = daysAgo(item.quoted_at)
  if (ago != null) parts.push(`Quote provided ${ago === 0 ? 'today' : `${ago} day${ago === 1 ? '' : 's'} ago`}.`)
  if (item.follow_up_date) {
    const today = localDateIn(0)
    if (item.follow_up_date < today) parts.push(`Follow-up was due ${shortDate(item.follow_up_date)}.`)
    else if (item.follow_up_date === today) parts.push('Follow-up is due today.')
    else parts.push(`Next follow-up ${shortDate(item.follow_up_date)}.`)
  } else {
    parts.push('No follow-up date set.')
  }
  return parts.join(' ')
}

export function QuoteFollowUpPanel({
  item,
  team,
  myProducerId,
  busy,
  errorText,
  onAssign,
  onReached,
  onNotReached,
  onSkip,
}: {
  item: QuoteItem
  /** Who a quote can be assigned to, or an appointment booked with. */
  team: QuoteTeamMember[]
  myProducerId: string
  busy: boolean
  errorText: string | null
  /** Make this person the quote's owner (yourself to take it). */
  onAssign: (producerId: string) => void
  onReached: (payload: ReachedPayload) => void
  /** Record a call that did not connect. sendToLsp true is the operator's
   * explicit decision to send the quote back to the referring LSP. */
  onNotReached: (note: string, sendToLsp: boolean) => void
  onSkip: () => void
}) {
  const [reach, setReach] = useState<'reached' | 'not-reached' | null>(null)
  const [outcome, setOutcome] = useState<ReachedOutcome | null>(null)
  const [followUp, setFollowUp] = useState<string>(() => localDateIn(3))
  const [apptDate, setApptDate] = useState('')
  const [apptClock, setApptClock] = useState('')
  const [start, setStart] = useState<'now' | 'appointment' | null>(null)
  // Who the appointment is with: the quote's owner when there is one, else me.
  const [apptWith, setApptWith] = useState<string>(() =>
    item.owner_id && team.some((m) => m.id === item.owner_id) ? item.owner_id : myProducerId,
  )
  const [note, setNote] = useState('')

  const phone = item.phone
  const detailLines = useMemo(() => {
    const lines: { label: string; value: string }[] = []
    if (item.quote.carrier) lines.push({ label: 'Carrier', value: item.quote.carrier })
    if (item.quote.product_type) lines.push({ label: 'Product', value: item.quote.product_type })
    const face = money(item.quote.face_amount)
    if (face) lines.push({ label: 'Face amount', value: face })
    const prem = money(item.quote.annual_premium)
    if (prem) lines.push({ label: 'Annual premium', value: prem })
    return lines
  }, [item.quote])

  const apptReady = apptDate !== '' && apptClock !== '' && apptWith !== ''
  const reachedReady =
    outcome === 'interested'
      ? followUp !== ''
      : outcome === 'move_forward'
        ? start === 'now' || (start === 'appointment' && apptReady)
        : outcome === 'not_interested'

  function recordReached() {
    if (!outcome) return
    const booking = outcome === 'move_forward' && start === 'appointment'
    onReached({
      outcome,
      note: note.trim(),
      follow_up_date: outcome === 'interested' ? followUp : undefined,
      start: outcome === 'move_forward' ? (start ?? undefined) : undefined,
      appointment: booking ? { date: apptDate, clock: apptClock, producerId: apptWith } : undefined,
    })
  }

  return (
    <ActionPanel>
      <OwnerBar
        item={item}
        team={team}
        myProducerId={myProducerId}
        busy={busy}
        onAssign={onAssign}
      />
      <div className="space-y-3">
        <CallMentorCap heading={`Follow up with ${item.customer_name}`}>
          This customer was given a quote and has not decided. Call to find out where they are. If you reach
          them, record whether they are still interested, ready to move forward, or not interested. If you do
          not, log the attempt. Sending a quote back to the LSP is your call, never automatic.
        </CallMentorCap>
        <CallContextCard label="Quote follow-up" reason={reasonLine(item)} />
      </div>

      {/* Contact: only what the call needs. */}
      <div className="space-y-3 rounded-xl border border-surface-border bg-surface-muted/40 p-4">
        <CallButton phone={phone} />
        <CopyField label="Email" value={item.email} size="md" />
      </div>

      {/* The quote and what we know about contact so far. */}
      <div className="space-y-3">
        <ContextLabel>The quote</ContextLabel>
        {detailLines.length > 0 ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
            {detailLines.map((l) => (
              <div key={l.label}>
                <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">{l.label}</dt>
                <dd className="text-lg font-semibold text-ink">{l.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-base text-ink-secondary">No quote details were recorded on this case.</p>
        )}
        <div>
          <p className="text-base font-semibold text-ink">{item.contact_label}</p>
          <p className="text-sm text-ink-supporting">{item.contact_basis}</p>
        </div>
        {item.recent_touches.length > 0 && (
          <ul className="space-y-1.5">
            {item.recent_touches.slice(0, 3).map((t, i) => (
              <li key={`${t.touched_at}-${i}`} className="text-sm text-ink-secondary">
                <span className="font-semibold text-ink">
                  {TOUCH_LABEL[t.touch_type] ?? t.touch_type}
                </span>{' '}
                {shortDate(t.touched_at)}
                {t.touched_by ? `, ${t.touched_by}` : ''}
                {t.notes ? `: ${t.notes}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Call outcome. */}
      <BinaryChoice
        question="Did you reach them?"
        options={[
          { value: 'reached', label: 'Reached', icon: CircleCheck },
          { value: 'not-reached', label: "Didn't reach", icon: CircleX },
        ]}
        value={reach}
        onChange={(v) => {
          setReach(v)
          setOutcome(null)
          setStart(null)
        }}
        disabled={busy}
      />

      {reach === 'reached' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <ContextLabel>What did they say?</ContextLabel>
            <div className="grid gap-2 sm:grid-cols-3">
              {OUTCOMES.map((o) => (
                <WorkflowButton
                  key={o.value}
                  selected={outcome === o.value}
                  disabled={busy}
                  className="w-full justify-center"
                  onClick={() => { setOutcome(outcome === o.value ? null : o.value); setStart(null) }}
                >
                  {o.label}
                </WorkflowButton>
              ))}
            </div>
            {outcome && (
              <p className="text-sm text-ink-secondary">{OUTCOMES.find((o) => o.value === outcome)?.help}</p>
            )}
          </div>

          {outcome === 'interested' && (
            <div>
              <label htmlFor="qfu-next" className="block text-xs font-medium text-ink-secondary">
                Next follow-up
              </label>
              <input
                id="qfu-next"
                type="date"
                value={followUp}
                min={localDateIn(0)}
                disabled={busy}
                onChange={(e) => setFollowUp(e.target.value)}
                className={cn('mt-0.5 block', fieldCls)}
              />
            </div>
          )}

          {outcome === 'move_forward' && (
            <BinaryChoice
              question="When?"
              options={[
                { value: 'now', label: 'Starting now', icon: PlayCircle },
                { value: 'appointment', label: 'Set an appointment', icon: CalendarPlus },
              ]}
              value={start}
              onChange={setStart}
              disabled={busy}
            />
          )}

          {outcome === 'move_forward' && start === 'now' && (
            <p className="text-sm text-ink-secondary">
              No appointment needed. Recording this moves the quote to Working on application completion.
            </p>
          )}

          {outcome === 'move_forward' && start === 'appointment' && (
            <div className="flex flex-wrap gap-4">
              <div>
                <label htmlFor="qfu-appt-with" className="block text-xs font-medium text-ink-secondary">
                  With
                </label>
                <select
                  id="qfu-appt-with"
                  value={apptWith}
                  disabled={busy}
                  onChange={(e) => setApptWith(e.target.value)}
                  className={cn('mt-0.5 block', fieldCls)}
                >
                  {team.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === myProducerId ? `${m.name} (me)` : m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="qfu-appt-date" className="block text-xs font-medium text-ink-secondary">
                  Appointment date
                </label>
                <input
                  id="qfu-appt-date"
                  type="date"
                  value={apptDate}
                  min={localDateIn(0)}
                  disabled={busy}
                  onChange={(e) => setApptDate(e.target.value)}
                  className={cn('mt-0.5 block', fieldCls)}
                />
              </div>
              <div>
                <label htmlFor="qfu-appt-time" className="block text-xs font-medium text-ink-secondary">
                  Time <span className="font-normal text-ink-muted">(customer&apos;s clock)</span>
                </label>
                <select
                  id="qfu-appt-time"
                  value={apptClock}
                  disabled={busy}
                  onChange={(e) => setApptClock(e.target.value)}
                  className={cn('mt-0.5 block', fieldCls)}
                >
                  <option value="">Pick a time…</option>
                  {TIME_SLOTS.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {outcome && (
            <HistoryNotesField value={note} onChange={setNote} disabled={busy} idPrefix="qfu-reached" />
          )}

          <DoneSkipActions
            canComplete={reachedReady}
            busy={busy}
            doneLabel="Record call"
            onDone={recordReached}
            onSkip={onSkip}
          />
        </div>
      )}

      {reach === 'not-reached' && (
        <div className="space-y-4">
          <HistoryNotesField
            value={note}
            onChange={setNote}
            disabled={busy}
            idPrefix="qfu-not-reached"
            placeholder="For example: left a voicemail, no answer, wrong number."
          />
          <DoneSkipActions
            canComplete
            busy={busy}
            doneLabel="Record not reached"
            onDone={() => onNotReached(note.trim(), false)}
            onSkip={onSkip}
          />
          <div className="space-y-1.5 rounded-xl border border-surface-border p-4">
            <ContextLabel>Send back to the LSP</ContextLabel>
            {item.has_lsp ? (
              <>
                <p className="text-sm text-ink-secondary">
                  Records this attempt and asks {item.lsp_name ? item.lsp_name : 'the referring LSP'} to
                  re-engage the customer. Only you decide this.
                </p>
                <WorkflowButton
                  icon={Undo2}
                  disabled={busy}
                  className="w-full justify-center"
                  onClick={() => onNotReached(note.trim(), true)}
                >
                  Record not reached and send back to the LSP
                </WorkflowButton>
              </>
            ) : (
              <p className="text-sm text-ink-secondary">
                No LSP is on file for this quote, so it was not referred and cannot be sent back.
              </p>
            )}
          </div>
        </div>
      )}

      {reach === null && (
        <DoneSkipActions canComplete={false} busy={busy} onDone={() => {}} onSkip={onSkip} />
      )}

      {errorText && <p className="text-sm text-status-missing-strong">{errorText}</p>}
    </ActionPanel>
  )
}

/**
 * Who owns this quote, stated plainly at the top of the panel, with the two ways
 * to change it: take it yourself, or assign it to a teammate. An unowned quote is
 * called out in amber so it is not missed. Taking or assigning is always a
 * choice; nothing is assigned automatically.
 */
function OwnerBar({
  item,
  team,
  myProducerId,
  busy,
  onAssign,
}: {
  item: QuoteItem
  team: QuoteTeamMember[]
  myProducerId: string
  busy: boolean
  onAssign: (producerId: string) => void
}) {
  const [assignTo, setAssignTo] = useState('')
  const unowned = item.ownership === 'unowned'
  const owner =
    item.ownership === 'mine' ? 'You' : unowned ? 'No owner yet' : item.owner_name ?? 'A teammate'
  const others = team.filter((m) => m.id !== item.owner_id)
  return (
    <div
      className={cn(
        'space-y-3 rounded-xl border p-4',
        unowned ? 'border-amber-300 bg-amber-50' : 'border-surface-border bg-surface-muted/40',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <UserRound className={cn('size-5', unowned ? 'text-amber-800' : 'text-ink-supporting')} aria-hidden />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Owner</p>
            <p className={cn('text-xl font-semibold leading-tight', unowned ? 'text-amber-900' : 'text-ink')}>
              {owner}
            </p>
          </div>
        </div>
        {item.ownership !== 'mine' && (
          <WorkflowButton icon={HandHelping} selected disabled={busy} onClick={() => onAssign(myProducerId)}>
            Take it
          </WorkflowButton>
        )}
      </div>
      {unowned && (
        <p className="text-sm text-amber-900">Nobody owns this quote. Anyone can take it or assign it.</p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="qfu-assign" className="block text-xs font-medium text-ink-secondary">
            {unowned ? 'Assign to' : 'Reassign to'}
          </label>
          <select
            id="qfu-assign"
            value={assignTo}
            disabled={busy}
            onChange={(e) => setAssignTo(e.target.value)}
            className={cn('mt-0.5 block', fieldCls)}
          >
            <option value="">Pick a person…</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === myProducerId ? `${m.name} (me)` : m.name}
              </option>
            ))}
          </select>
        </div>
        <WorkflowButton
          disabled={busy || assignTo === ''}
          onClick={() => {
            onAssign(assignTo)
            setAssignTo('')
          }}
        >
          Assign
        </WorkflowButton>
      </div>
    </div>
  )
}
