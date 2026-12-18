'use client'

/**
 * AppointmentFields: the reusable "who, when, how long" picker for putting an
 * appointment on a producer's calendar. A Lego: it owns the draft, the
 * validation and the fields, and nothing about WHY the appointment is being set.
 *
 * Any workflow uses it the same way: a 1035 review, a referral the agency
 * called ("would you like to talk to a producer?" "yes, next Friday at 2"), a
 * follow-up set at the end of an appointment. The host supplies who can take the
 * appointment and the customer's time zone label; it calls `bookAppointment`
 * (`@/lib/calendar/book-appointment`) when the draft is ready.
 *
 *   - `useAppointmentDraft`  the draft state and readiness.
 *   - `AppointmentFields`    the controls. No Save button, so it embeds in any
 *                            panel's own Done.
 *
 * The time is the CUSTOMER'S clock, so it reads the same to the person on the
 * phone and to the calendar. Nothing here persists.
 */

import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { buildHalfHourSlots } from '@/lib/calendar/callback-precision'
import { APPOINTMENT_LENGTHS, DEFAULT_APPOINTMENT_MINUTES } from '@/lib/calendar/book-appointment'

const TIME_SLOTS = buildHalfHourSlots()

/** Someone an appointment can be with. */
export interface AppointmentWith {
  id: string
  name: string
}

export interface AppointmentDraft {
  withId: string
  date: string
  clock: string
  durationMinutes: number
}

export interface AppointmentDraftApi {
  draft: AppointmentDraft
  setWithId: (id: string) => void
  setDate: (date: string) => void
  setClock: (clock: string) => void
  setDurationMinutes: (minutes: number) => void
  /** Who, a date that is not in the past, and a time are all chosen. */
  ready: boolean
  reset: () => void
}

/** Today as 'YYYY-MM-DD' on the operator's own calendar. */
function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** defaultWithId '' leaves the choice to the scheduler. defaultMinutes is the
 * length to start from (a 1035 review starts at 60). */
export function useAppointmentDraft(defaultWithId = '', defaultMinutes = DEFAULT_APPOINTMENT_MINUTES): AppointmentDraftApi {
  const blank = (): AppointmentDraft => ({
    withId: defaultWithId,
    date: '',
    clock: '',
    durationMinutes: defaultMinutes,
  })
  const [draft, setDraft] = useState<AppointmentDraft>(blank)
  const ready = useMemo(
    () => draft.withId !== '' && draft.date !== '' && draft.date >= todayIso() && draft.clock !== '',
    [draft],
  )
  return {
    draft,
    setWithId: (withId) => setDraft((d) => ({ ...d, withId })),
    setDate: (date) => setDraft((d) => ({ ...d, date })),
    setClock: (clock) => setDraft((d) => ({ ...d, clock })),
    setDurationMinutes: (durationMinutes) => setDraft((d) => ({ ...d, durationMinutes })),
    ready,
    reset: () => setDraft(blank()),
  }
}

const fieldCls =
  'mt-0.5 block rounded-lg border border-surface-border-strong px-2.5 py-1.5 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-wash'

export function AppointmentFields({
  api,
  team,
  myProducerId,
  customerZoneLabel = null,
  withLabel = 'With',
  busy = false,
  idPrefix = 'appt',
}: {
  api: AppointmentDraftApi
  /** The people the appointment can be with. */
  team: AppointmentWith[]
  /** The signed-in producer, marked "(me)" in the list. */
  myProducerId?: string
  /** The customer's zone, e.g. "CT", shown beside the time. */
  customerZoneLabel?: string | null
  withLabel?: string
  busy?: boolean
  idPrefix?: string
}) {
  const { draft, setWithId, setDate, setClock, setDurationMinutes } = api
  const id = (s: string) => `${idPrefix}-${s}`
  return (
    <div className="flex flex-wrap gap-4">
      <div>
        <label htmlFor={id('with')} className="block text-xs font-medium text-ink-secondary">
          {withLabel}
        </label>
        <select
          id={id('with')}
          value={draft.withId}
          disabled={busy}
          onChange={(e) => setWithId(e.target.value)}
          className={fieldCls}
        >
          {draft.withId === '' && <option value="">Pick who…</option>}
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === myProducerId ? `${m.name} (me)` : m.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id('date')} className="block text-xs font-medium text-ink-secondary">
          Date
        </label>
        <input
          id={id('date')}
          type="date"
          value={draft.date}
          min={todayIso()}
          disabled={busy}
          onChange={(e) => setDate(e.target.value)}
          className={fieldCls}
        />
      </div>
      <div>
        <label htmlFor={id('time')} className="block text-xs font-medium text-ink-secondary">
          Time
          <span className="ml-1 font-normal text-ink-muted">
            (customer&apos;s clock{customerZoneLabel ? `, ${customerZoneLabel}` : ''})
          </span>
        </label>
        <select
          id={id('time')}
          value={draft.clock}
          disabled={busy}
          onChange={(e) => setClock(e.target.value)}
          className={fieldCls}
        >
          <option value="">Pick a time…</option>
          {TIME_SLOTS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id('length')} className="block text-xs font-medium text-ink-secondary">
          Length
        </label>
        <select
          id={id('length')}
          value={draft.durationMinutes}
          disabled={busy}
          onChange={(e) => setDurationMinutes(Number(e.target.value))}
          className={cn(fieldCls)}
        >
          {APPOINTMENT_LENGTHS.map((m) => (
            <option key={m} value={m}>{m} minutes</option>
          ))}
        </select>
      </div>
    </div>
  )
}
