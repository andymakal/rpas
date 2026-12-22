import { NextRequest } from 'next/server'
import { DateTime } from 'luxon'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { clockLabel } from '@/lib/calendar/callback-precision'
import { OUTCOME_MARKERS, REACHED_MARKER, buildUnusableMarker } from '@/lib/stewardship/outreach-attempts'
import { LIVE_BLOCK_STATUSES, agencyToday } from '@/lib/appointments/requests'
import { loadEligiblePeople } from '@/lib/appointments/eligibility'
import { loadQuoteTeam } from '@/lib/quote-follow-up/worklist'
import { TRIAGE_RETRY_DAYS, TRIAGE_STAGE } from '@/lib/triage/worklist'
import {
  TRIAGE_DECLINE_CODES,
  TRIAGE_DECLINE_CONTEXT,
  TRIAGE_STAGE_AFTER,
  type TriageAction,
} from '@/lib/triage/outcomes'

/**
 * POST /api/triage-queue/[id]   ([id] is the case id)
 *
 * Record the outcome of a triage call. One route, one `action`:
 *
 *   { action: 'not_reached', note?, voicemail?, text?, email?, bad_number?, send_to_lsp? }
 *     The call did not connect. Logs the attempt with the follow-up touches the
 *     caller completed (each its own history row at the SAME instant, so history
 *     shows one attempt), and holds the referral in Triage for TRIAGE_RETRY_DAYS.
 *     With send_to_lsp true (the caller's own decision, never automatic) the
 *     referral goes back to the referring LSP (stage lsp_contact_needed).
 *
 *   { action: 'appointment', appointment_id, date, clock, with_id, with_name, note? }
 *     YES, set an appointment. The calendar block was already created (by
 *     /api/calendar/appointments, which carries the double-booking guard); this
 *     confirms it references this case, then moves the case to appointment_set
 *     with that producer.
 *
 *   { action: 'quote_request', producer_id, follow_up_date, note? }
 *     YES, they want a quote. A request to a producer like an appointment, with
 *     no fixed time: stage quote_requested, the producer, and the date they will
 *     reach out by. A quote is never sent from Triage.
 *
 *   { action: 'declined', lost_reason_id, note? }       NO: stage not_interested.
 *   { action: 'later', date, note? }                    LATER: back on a real date.
 *   { action: 'other_service', note? }                  SOMETHING ELSE: existing_service.
 *
 * Writes go to the tables the rest of the app reads: case_touches (the contact
 * log) and cases. Stage history comes from the database trigger on cases; do
 * NOT insert case_status_history here, or every move is recorded twice. Only a
 * case still in Triage can be acted on, so a stale screen cannot move a case a
 * teammate already moved.
 */
type Body = {
  action?: TriageAction
  note?: string
  voicemail?: boolean
  text?: boolean
  email?: boolean
  bad_number?: boolean
  send_to_lsp?: boolean
  appointment_id?: string
  date?: string
  clock?: string
  with_id?: string
  with_name?: string
  producer_id?: string
  follow_up_date?: string
  lost_reason_id?: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const NOTE_MAX = 2000
const ACTIONS: TriageAction[] = ['not_reached', 'appointment', 'quote_request', 'declined', 'later', 'other_service']

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false
  const d = DateTime.fromISO(v)
  return d.isValid && d.toISODate() === v
}

function dayLabel(iso: string): string {
  return DateTime.fromISO(iso).toFormat('ccc, LLL d')
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })
  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const producer = await resolveProducerForUser(user.id)
  if (!producer) {
    return Response.json({ error: 'Your account has no team member profile, so it cannot work triage.' }, { status: 403 })
  }

  const { id } = await params
  let body: Body
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const action = body.action
  if (!action || !ACTIONS.includes(action)) return Response.json({ error: 'Unknown action' }, { status: 400 })
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) : ''
  const supabase = createAdminClient()

  const { data: current, error: fetchErr } = await supabase
    .from('cases')
    .select('id, customer_id, internal_status, touches, agent_id, lsp_name, lsp_email')
    .eq('id', id)
    .eq('is_test', false)
    .maybeSingle()
  if (fetchErr) return Response.json({ error: fetchErr.message }, { status: 500 })
  if (!current) return Response.json({ error: 'Referral not found' }, { status: 404 })
  if (current.internal_status !== TRIAGE_STAGE || !current.customer_id) {
    return Response.json({ error: 'This referral has already moved on. Refresh the list.' }, { status: 409 })
  }

  const now = new Date().toISOString()
  const updates: Record<string, unknown> = { last_contact_at: now, updated_at: now }
  let toStatus: string | null = TRIAGE_STAGE_AFTER[action]
  let lead: string
  let marker: string = REACHED_MARKER
  let channelTouches = 0

  if (action === 'not_reached') {
    const hasLsp = !!current.agent_id || !!current.lsp_name?.trim() || !!current.lsp_email?.trim()
    if (body.send_to_lsp === true) {
      if (!hasLsp) {
        return Response.json(
          { error: 'This referral has no referring LSP on file, so it cannot be sent back.' },
          { status: 400 },
        )
      }
      toStatus = 'lsp_contact_needed'
      updates.follow_up_date = null
      lead = 'Triage call: not reached, sent back to the LSP'
    } else {
      updates.follow_up_date = agencyToday(TRIAGE_RETRY_DAYS)
      lead = body.bad_number === true ? 'Triage call: not reached, bad number' : 'Triage call: not reached'
    }
    marker = OUTCOME_MARKERS.no_contact
    if (body.bad_number === true) {
      const { data: cust } = await supabase.from('customers').select('phone').eq('id', current.customer_id).maybeSingle()
      marker = buildUnusableMarker('call', (cust as { phone: string | null } | null)?.phone ?? null)
    }
    for (const t of ['voicemail', 'text', 'email'] as const) {
      // A phone touch cannot be completed on a bad number.
      if (body[t] === true && !(body.bad_number === true && t !== 'email')) channelTouches += 1
    }
  } else if (action === 'appointment') {
    if (!body.appointment_id || !body.with_id) {
      return Response.json({ error: 'The appointment is required.' }, { status: 400 })
    }
    if (!isValidDate(body.date) || !/^\d{2}:\d{2}$/.test(body.clock ?? '')) {
      return Response.json({ error: 'The appointment date and time are required.' }, { status: 400 })
    }
    const team = await loadEligiblePeople(supabase, 'life_review')
    if (!team.some((m) => m.id === body.with_id)) {
      return Response.json({ error: 'That person cannot take this appointment.' }, { status: 400 })
    }
    const { data: block, error: bErr } = await supabase
      .from('calendar_blocks')
      .select('id')
      .eq('id', body.appointment_id)
      .eq('source_type', 'case')
      .eq('source_id', id)
      .eq('is_current', true)
      .in('status', [...LIVE_BLOCK_STATUSES])
      .maybeSingle()
    if (bErr) return Response.json({ error: bErr.message }, { status: 500 })
    if (!block) {
      return Response.json(
        { error: 'The appointment is not on the calendar for this customer, so the call was not recorded.' },
        { status: 409 },
      )
    }
    updates.appointment_date = body.date
    updates.producer_id = body.with_id
    updates.follow_up_date = null
    const who = body.with_name?.trim() ? ` with ${body.with_name.trim().slice(0, 80)}` : ''
    lead = `Triage call: reached, appointment set for ${dayLabel(body.date)} at ${clockLabel(body.clock as string)}${who}`
  } else if (action === 'quote_request') {
    const quoters = await loadQuoteTeam(supabase)
    if (!body.producer_id || !quoters.some((m) => m.id === body.producer_id)) {
      return Response.json({ error: 'Pick the producer who will prepare the quote.' }, { status: 400 })
    }
    if (!isValidDate(body.follow_up_date) || body.follow_up_date < agencyToday()) {
      return Response.json({ error: 'Pick a date the producer will reach out by that is not in the past.' }, { status: 400 })
    }
    updates.producer_id = body.producer_id
    updates.follow_up_date = body.follow_up_date
    const who = quoters.find((m) => m.id === body.producer_id)?.name
    lead = `Triage call: reached, wants a quote. ${who ?? 'A producer'} will reach out by ${dayLabel(body.follow_up_date)}`
  } else if (action === 'declined') {
    if (!body.lost_reason_id) return Response.json({ error: 'Pick why they are not interested.' }, { status: 400 })
    const { data: reason, error: rErr } = await supabase
      .from('lost_reasons')
      .select('id, agency_label, internal_code')
      .eq('id', body.lost_reason_id ?? '')
      .eq('context', TRIAGE_DECLINE_CONTEXT)
      .maybeSingle()
    if (rErr) return Response.json({ error: rErr.message }, { status: 500 })
    if (!reason || !(TRIAGE_DECLINE_CODES as readonly string[]).includes(reason.internal_code as string)) {
      return Response.json({ error: 'Pick why they are not interested.' }, { status: 400 })
    }
    updates.lost_reason_id = reason.id
    updates.follow_up_date = null
    lead = `Triage call: reached, not interested (${(reason.agency_label as string).replace(/^Not interested — /, '').toLowerCase()})`
  } else if (action === 'later') {
    if (!isValidDate(body.date) || body.date < agencyToday()) {
      return Response.json({ error: 'Pick a call-back date that is not in the past.' }, { status: 400 })
    }
    updates.follow_up_date = body.date
    lead = `Triage call: reached, asked to be called back on ${dayLabel(body.date)}`
  } else {
    updates.follow_up_date = null
    lead = 'Triage call: reached, wants to talk about something else (existing customer)'
  }

  updates.touches = (current.touches ?? 0) + 1 + channelTouches
  if (toStatus) {
    updates.internal_status = toStatus
    updates.status_entered_at = now
  }

  // Move the case first, guarded on the stage, so a referral a teammate moved a
  // moment ago is never logged against or moved again.
  const { data: moved, error: updErr } = await supabase
    .from('cases')
    .update(updates)
    .eq('id', id)
    .eq('internal_status', TRIAGE_STAGE)
    .select('id')
    .maybeSingle()
  if (updErr) return Response.json({ error: updErr.message }, { status: 500 })
  if (!moved) {
    return Response.json({ error: 'This referral has already moved on. Refresh the list.' }, { status: 409 })
  }

  const { data: profile } = await supabase.from('staff_profiles').select('display_name').eq('id', user.id).maybeSingle()
  const touchedBy = profile?.display_name ?? user.email?.split('@')[0] ?? null

  // The call, plus (for a call that did not connect) each follow-up touch the
  // caller completed, all at one instant so history groups them as one attempt.
  const callText = note ? `${lead}. ${note}` : `${lead}.`
  const rows: { case_id: string; touch_type: string; notes: string | null; touched_at: string; touched_by: string | null }[] = [
    { case_id: id, touch_type: 'call', notes: `${callText} ${marker}`, touched_at: now, touched_by: touchedBy },
  ]
  if (action === 'not_reached') {
    for (const t of ['voicemail', 'text', 'email'] as const) {
      if (body[t] !== true) continue
      if (body.bad_number === true && t !== 'email') continue
      rows.push({ case_id: id, touch_type: t, notes: null, touched_at: now, touched_by: touchedBy })
    }
  }
  const { error: touchErr } = await supabase.from('case_touches').insert(rows)
  if (touchErr) {
    console.error('triage touch insert failed:', touchErr)
    return Response.json(
      { error: `The referral was updated but the call was not added to history: ${touchErr.message}` },
      { status: 500 },
    )
  }
  return Response.json({ data: { case_id: id, status: toStatus ?? TRIAGE_STAGE } })
}
