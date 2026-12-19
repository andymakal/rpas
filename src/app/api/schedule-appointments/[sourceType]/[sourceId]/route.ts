import { NextRequest } from 'next/server'
import { DateTime } from 'luxon'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { clockLabel } from '@/lib/calendar/callback-precision'
import { OUTCOME_MARKERS, REACHED_MARKER, buildUnusableMarker } from '@/lib/stewardship/outreach-attempts'
import {
  LIVE_BLOCK_STATUSES,
  PROJECT_REVIEW_SOURCE,
  RETRY_DAYS,
  agencyToday,
} from '@/lib/appointments/requests'

/**
 * POST /api/schedule-appointments/[sourceType]/[sourceId]
 *
 * Record the outcome of the call that tries to set an appointment. One route for
 * every source of work; the source decides what an outcome changes. Today the
 * only source is a 1035 review candidate (project_customer_review, whose
 * sourceId is the project_customer_reviews row).
 *
 *   { action: 'booked', appointment_id, date, clock, with_name, note? }
 *     The calendar appointment was already created (by /api/calendar/
 *     appointments, which carries the double-booking guard). This confirms that
 *     appointment really references this request, then logs the call. The
 *     request leaves the queue because a live appointment now references it,
 *     not because anything here marks it done.
 *
 *   { action: 'call_later', date, note? }
 *     They are reached but asked for another day. Held until that date.
 *
 *   { action: 'not_reached', note?, voicemail?, text?, email?, bad_number? }
 *     The call did not connect. Like every outreach call, the attempt carries
 *     the follow-up touches the caller completed (voicemail, text, email); each
 *     is written as its own history row at the SAME instant as the call, so the
 *     history shows one attempt with its touches. A bad number is written with
 *     the same value-scoped marker the servicing call uses, so history reads
 *     "Bad Number". (It does not yet send the customer to Contact Research; the
 *     shared channel-usability read counts only servicing-onboarding rows.)
 *     Held for RETRY_DAYS, then due again.
 *
 *   { action: 'declined', note? }
 *     They do not want an appointment. The request leaves the queue and the
 *     decision goes back to the producer. The system closes nothing.
 *
 * Every outcome adds one entry to the customer's history (case_touches) and
 * counts as an attempt. Nothing here touches stewardship cadence: the note has
 * no servicing-onboarding marker, so it is never read as an outreach attempt.
 */
type Body = {
  action?: 'booked' | 'call_later' | 'not_reached' | 'declined'
  voicemail?: boolean
  text?: boolean
  email?: boolean
  bad_number?: boolean
  note?: string
  date?: string
  clock?: string
  appointment_id?: string
  with_name?: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const NOTE_MAX = 2000

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false
  const d = DateTime.fromISO(v)
  return d.isValid && d.toISODate() === v
}

function dayLabel(iso: string): string {
  return DateTime.fromISO(iso).toFormat('ccc, LLL d')
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sourceType: string; sourceId: string }> },
) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })
  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const producer = await resolveProducerForUser(user.id)
  if (!producer) {
    return Response.json(
      { error: 'Your account has no team member profile, so it cannot schedule appointments.' },
      { status: 403 },
    )
  }

  const { sourceType, sourceId } = await params
  if (sourceType !== PROJECT_REVIEW_SOURCE) {
    return Response.json({ error: 'Unknown source of appointment work.' }, { status: 400 })
  }
  let body: Body
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) : ''
  const supabase = createAdminClient()

  const { data: review, error: readErr } = await supabase
    .from('project_customer_reviews')
    .select('id, customer_id, determination, schedule_attempts, schedule_declined_at, projects!inner ( status )')
    .eq('id', sourceId)
    .maybeSingle()
  if (readErr) return Response.json({ error: readErr.message }, { status: 500 })
  if (!review) return Response.json({ error: 'That review was not found.' }, { status: 404 })
  const projectStatus = (review.projects as unknown as { status: string | null } | null)?.status
  if (projectStatus === 'archived') {
    return Response.json({ error: 'That project is archived, so it cannot be changed.' }, { status: 409 })
  }
  if (review.determination !== 'candidate' || review.schedule_declined_at) {
    return Response.json({ error: 'This customer is no longer waiting for an appointment. Refresh the list.' }, { status: 409 })
  }

  // A live appointment that already references this request.
  const { data: live, error: liveErr } = await supabase
    .from('calendar_blocks')
    .select('id')
    .eq('source_type', PROJECT_REVIEW_SOURCE)
    .eq('source_id', sourceId)
    .eq('is_current', true)
    .in('status', [...LIVE_BLOCK_STATUSES])
  if (liveErr) return Response.json({ error: liveErr.message }, { status: 500 })
  const liveIds = new Set(((live ?? []) as { id: string }[]).map((b) => b.id))

  const now = new Date().toISOString()
  const updates: Record<string, unknown> = {
    schedule_attempts: (review.schedule_attempts ?? 0) + 1,
    schedule_last_attempt_at: now,
    updated_at: now,
  }
  let lead: string

  if (body.action === 'booked') {
    if (!body.appointment_id || !liveIds.has(body.appointment_id)) {
      return Response.json(
        { error: 'The appointment is not on the calendar for this customer, so the call was not recorded.' },
        { status: 409 },
      )
    }
    if (!isValidDate(body.date) || !/^\d{2}:\d{2}$/.test(body.clock ?? '')) {
      return Response.json({ error: 'The appointment date and time are required.' }, { status: 400 })
    }
    updates.schedule_next_attempt_on = null
    const who = body.with_name?.trim() ? ` with ${body.with_name.trim().slice(0, 80)}` : ''
    lead = `1035 review scheduling call: reached, appointment set for ${dayLabel(body.date)} at ${clockLabel(body.clock as string)}${who}`
  } else {
    // Any other outcome needs the request to still be open.
    if (liveIds.size > 0) {
      return Response.json({ error: 'This customer already has an appointment. Refresh the list.' }, { status: 409 })
    }
    if (body.action === 'call_later') {
      if (!isValidDate(body.date) || body.date < agencyToday()) {
        return Response.json({ error: 'Pick a call-back date that is not in the past.' }, { status: 400 })
      }
      updates.schedule_next_attempt_on = body.date
      lead = `1035 review scheduling call: reached, asked to be called back on ${dayLabel(body.date)}`
    } else if (body.action === 'not_reached') {
      updates.schedule_next_attempt_on = agencyToday(RETRY_DAYS)
      lead = body.bad_number === true
        ? '1035 review scheduling call: not reached, bad number'
        : '1035 review scheduling call: not reached'
    } else if (body.action === 'declined') {
      updates.schedule_declined_at = now
      updates.schedule_next_attempt_on = null
      lead = '1035 review scheduling call: reached, does not want a review appointment. Returned to the producer to decide'
    } else {
      return Response.json({ error: 'Unknown action' }, { status: 400 })
    }
  }

  // Guarded on the request still being open, so two people finishing the same
  // customer at once cannot both record it.
  const { data: moved, error: updErr } = await supabase
    .from('project_customer_reviews')
    .update(updates)
    .eq('id', sourceId)
    .eq('determination', 'candidate')
    .is('schedule_declined_at', null)
    .select('id')
    .maybeSingle()
  if (updErr) return Response.json({ error: updErr.message }, { status: 500 })
  if (!moved) {
    return Response.json({ error: 'Someone else just recorded this customer. Refresh the list.' }, { status: 409 })
  }

  const { data: profile } = await supabase
    .from('staff_profiles')
    .select('display_name')
    .eq('id', user.id)
    .maybeSingle()
  const touchedBy = profile?.display_name ?? user.email?.split('@')[0] ?? null

  // The call, plus (for a call that did not connect) each follow-up touch the
  // caller completed, all at one instant so history groups them as one attempt.
  // Markers follow the shared convention: [reached] for a connected call,
  // [no-contact] for one that did not, a value-scoped unusable marker for a bad
  // number. The employee's note sits between the sentence and the marker.
  let callMarker = body.action === 'not_reached' ? OUTCOME_MARKERS.no_contact : REACHED_MARKER
  if (body.action === 'not_reached' && body.bad_number === true) {
    const { data: cust } = await supabase.from('customers').select('phone').eq('id', review.customer_id).maybeSingle()
    callMarker = buildUnusableMarker('call', (cust as { phone: string | null } | null)?.phone ?? null)
  }
  const callText = note ? `${lead}. ${note}` : `${lead}.`
  const rows: { customer_id: string; touch_type: string; notes: string | null; touched_at: string; touched_by: string | null }[] = [
    { customer_id: review.customer_id, touch_type: 'call', notes: `${callText} ${callMarker}`, touched_at: now, touched_by: touchedBy },
  ]
  if (body.action === 'not_reached') {
    // The touch rows carry no note of their own: the call row above says what the
    // attempt was, and history groups the touches under it.
    const touches: ('voicemail' | 'text' | 'email')[] = ['voicemail', 'text', 'email']
    for (const t of touches) {
      if (body[t] !== true) continue
      // A phone touch cannot be completed on a bad number.
      if (body.bad_number === true && t !== 'email') continue
      rows.push({
        customer_id: review.customer_id,
        touch_type: t,
        notes: null,
        touched_at: now,
        touched_by: touchedBy,
      })
    }
  }
  const { error: touchErr } = await supabase.from('case_touches').insert(rows)
  if (touchErr) {
    console.error('schedule-appointments touch insert failed:', touchErr)
    return Response.json(
      { error: `The outcome was saved but the call was not added to history: ${touchErr.message}` },
      { status: 500 },
    )
  }
  return Response.json({ data: { source_id: sourceId, action: body.action } })
}
