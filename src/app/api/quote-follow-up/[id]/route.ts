import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { QUOTE_NOTE_PREFIX } from '@/lib/quote-follow-up/classify'

/**
 * POST /api/quote-follow-up/[id]   ([id] is the case id)
 *
 * The writes behind the Quote Follow-Up workflow. One route, one `action`:
 *
 *   { action: 'claim' }
 *     Take an UNOWNED quote: sets cases.producer_id to the caller, only while it
 *     is still unowned (so two people grabbing the same quote cannot both win).
 *
 *   { action: 'reached', outcome, note?, follow_up_date?, appointment_date? }
 *     The call connected. Logs the call and applies the chosen outcome:
 *       interested      -> next follow-up date (required)
 *       move_forward    -> stage appointment_set + appointment_date (the
 *                          calendar appointment itself is created first by
 *                          /api/calendar/appointments, the calendar spine)
 *       not_interested  -> stage not_interested
 *
 *   { action: 'not_reached', note?, send_to_lsp }
 *     The call did not connect. Logs the attempt and sets the next follow-up two
 *     days out (the same cadence the contact-log touch route uses). Sending the
 *     quote back to the referring LSP (stage lsp_contact_needed) happens ONLY
 *     when the operator asks for it (send_to_lsp true). The system never decides
 *     that. A quote with no referring LSP cannot be sent back.
 *
 * Writes go through the existing tables the rest of the app reads: case_touches
 * (the contact log, with the outcome in the note), cases (follow-up date, stage,
 * owner), and case_status_history. No new table. Only quotes still at the
 * `quoted` stage can be acted on, so a stale screen cannot move a quote that a
 * teammate already moved.
 */
type Body = {
  action?: 'claim' | 'reached' | 'not_reached'
  outcome?: 'interested' | 'move_forward' | 'not_interested'
  note?: string
  follow_up_date?: string
  appointment_date?: string
  send_to_lsp?: boolean
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const NOTE_MAX = 2000

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

function addDays(days: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const OUTCOME_TEXT: Record<NonNullable<Body['outcome']>, string> = {
  interested: 'still interested, next follow-up scheduled',
  move_forward: 'ready to move forward, appointment set',
  not_interested: 'not interested',
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const producer = await resolveProducerForUser(user.id)
  if (!producer) {
    return Response.json(
      { error: 'Your account has no team member profile, so it cannot work quotes.' },
      { status: 403 },
    )
  }

  const { id } = await params
  let body: Body
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) : ''

  const supabase = createAdminClient()
  const { data: current, error: fetchErr } = await supabase
    .from('cases')
    .select('id, internal_status, producer_id, agent_id, touches')
    .eq('id', id)
    .eq('is_test', false)
    .maybeSingle()
  if (fetchErr) return Response.json({ error: fetchErr.message }, { status: 500 })
  if (!current) return Response.json({ error: 'Quote not found' }, { status: 404 })
  if (current.internal_status !== 'quoted') {
    return Response.json(
      { error: 'This quote has already moved on. Refresh the list.' },
      { status: 409 },
    )
  }

  const now = new Date().toISOString()

  // ── Claim ────────────────────────────────────────────────────────────────
  if (body.action === 'claim') {
    const { data: claimed, error } = await supabase
      .from('cases')
      .update({ producer_id: producer.id, updated_at: now })
      .eq('id', id)
      .eq('internal_status', 'quoted')
      .is('producer_id', null)
      .select('id')
      .maybeSingle()
    if (error) return Response.json({ error: error.message }, { status: 500 })
    if (!claimed) {
      return Response.json(
        { error: 'Someone else just took this quote. Refresh the list.' },
        { status: 409 },
      )
    }
    return Response.json({ data: { case_id: id, producer_id: producer.id } })
  }

  // ── Reached / not reached: both log the call ─────────────────────────────
  if (body.action !== 'reached' && body.action !== 'not_reached') {
    return Response.json({ error: 'Unknown action' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {
    touches: (current.touches ?? 0) + 1,
    last_contact_at: now,
    updated_at: now,
  }
  let toStatus: string | null = null
  let touchLead: string

  if (body.action === 'reached') {
    const outcome = body.outcome
    if (outcome !== 'interested' && outcome !== 'move_forward' && outcome !== 'not_interested') {
      return Response.json({ error: 'A reached outcome is required' }, { status: 400 })
    }
    if (outcome === 'interested') {
      if (!isValidDate(body.follow_up_date) || body.follow_up_date < addDays(-1)) {
        return Response.json({ error: 'Pick a next follow-up date that is not in the past' }, { status: 400 })
      }
      updates.follow_up_date = body.follow_up_date
    } else if (outcome === 'move_forward') {
      if (!isValidDate(body.appointment_date)) {
        return Response.json({ error: 'An appointment date is required' }, { status: 400 })
      }
      updates.appointment_date = body.appointment_date
      toStatus = 'appointment_set'
    } else {
      toStatus = 'not_interested'
    }
    touchLead = `${QUOTE_NOTE_PREFIX.reached}: ${OUTCOME_TEXT[outcome]}`
  } else {
    updates.follow_up_date = isValidDate(body.follow_up_date) ? body.follow_up_date : addDays(2)
    if (body.send_to_lsp === true) {
      if (!current.agent_id) {
        return Response.json(
          { error: 'This quote has no referring LSP on file, so it cannot be sent back.' },
          { status: 400 },
        )
      }
      toStatus = 'lsp_contact_needed'
    }
    touchLead = `${QUOTE_NOTE_PREFIX.notReached}${toStatus ? ': sent back to the LSP' : ''}`
  }

  if (toStatus) {
    updates.internal_status = toStatus
    updates.status_entered_at = now
  }

  // Who is logging it (same attribution the contact-log touch route uses).
  const { data: profile } = await supabase
    .from('staff_profiles')
    .select('display_name')
    .eq('id', user.id)
    .maybeSingle()
  const touchedBy = profile?.display_name ?? user.email?.split('@')[0] ?? null

  // Move the case first, guarded on the stage, so a quote a teammate moved a
  // moment ago is never logged against or moved again.
  const { data: moved, error: updErr } = await supabase
    .from('cases')
    .update(updates)
    .eq('id', id)
    .eq('internal_status', 'quoted')
    .select('id')
    .maybeSingle()
  if (updErr) return Response.json({ error: updErr.message }, { status: 500 })
  if (!moved) {
    return Response.json(
      { error: 'This quote has already moved on. Refresh the list.' },
      { status: 409 },
    )
  }

  const { error: touchErr } = await supabase.from('case_touches').insert({
    case_id: id,
    touch_type: 'call',
    notes: note ? `${touchLead}. ${note}` : touchLead,
    touched_at: now,
    touched_by: touchedBy,
  })
  if (touchErr) {
    console.error('quote-follow-up touch insert failed:', touchErr)
    return Response.json(
      { error: `The quote was updated but the call was not logged: ${touchErr.message}` },
      { status: 500 },
    )
  }

  if (toStatus) {
    const { error: histErr } = await supabase.from('case_status_history').insert({
      case_id: id,
      from_status: 'quoted',
      to_status: toStatus,
      changed_at: now,
    })
    if (histErr) console.error('quote-follow-up history insert failed:', histErr)
  }

  return Response.json({ data: { case_id: id, status: toStatus ?? 'quoted' } })
}
