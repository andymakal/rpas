import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { QUOTE_NOTE_PREFIX } from '@/lib/quote-follow-up/classify'
import { isQuoteStage, loadQuoteTeam, QUOTE_STAGES } from '@/lib/quote-follow-up/worklist'

/**
 * POST /api/quote-follow-up/[id]   ([id] is the case id)
 *
 * The writes behind the Quote Follow-Up workflow. One route, one `action`:
 *
 *   { action: 'assign', producer_id, expected_owner_id }
 *     Set who owns the quote: take it yourself (producer_id = you) or hand it to
 *     a teammate. Guarded on the owner the screen showed (expected_owner_id, null
 *     for unowned), so two people changing ownership at once cannot both win.
 *     The new owner must be someone routed to Quote follow-up.
 *
 *   { action: 'reached', outcome, note?, follow_up_date?, start?, appointment_date? }
 *     The call connected. Logs the call and applies the chosen outcome:
 *       interested      -> next follow-up date (required)
 *       move_forward + start 'now'
 *                       -> they are starting right now, no appointment: stage
 *                          app_submitted (Working on application completion)
 *       move_forward + start 'appointment'
 *                       -> stage appointment_set + appointment_date. The calendar
 *                          appointment itself, with whichever producer was
 *                          picked, is created first by /api/calendar/appointments
 *                          (the calendar spine).
 *       not_interested  -> stage not_interested
 *
 *   { action: 'not_reached', note?, send_to_lsp }
 *     The call did not connect. Logs the attempt, moves the quote to
 *     quote_no_contact ("Quote: Following Up") and sets the next follow-up three
 *     days out, the same result as the case page's No Contact button. Sending the
 *     quote back to the referring LSP (stage lsp_contact_needed, the case page's
 *     Send to Re-Warm) happens ONLY when the operator asks for it (send_to_lsp
 *     true). The system never decides that. A quote with no referring LSP (no
 *     agent record and no LSP name or email captured at intake) cannot be sent
 *     back.
 *
 * Quotes at either quote stage ('quoted' or 'quote_no_contact') can be worked.
 *
 * Writes go through the existing tables the rest of the app reads: case_touches
 * (the contact log, with the outcome in the note) and cases (follow-up date,
 * stage, owner). Stage history comes from the cases trigger. No new table. Only quotes still at the
 * `quoted` stage can be acted on, so a stale screen cannot move a quote that a
 * teammate already moved.
 */
type Body = {
  action?: 'assign' | 'reached' | 'not_reached'
  producer_id?: string
  expected_owner_id?: string | null
  outcome?: 'interested' | 'move_forward' | 'not_interested'
  start?: 'now' | 'appointment'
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

const OUTCOME_TEXT = {
  interested: 'still interested, next follow-up scheduled',
  move_forward: 'ready to move forward, appointment set',
  move_forward_now: 'ready to move forward, starting the application now',
  not_interested: 'not interested',
} as const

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
    .select('id, internal_status, producer_id, agent_id, lsp_name, lsp_email, touches')
    .eq('id', id)
    .eq('is_test', false)
    .maybeSingle()
  if (fetchErr) return Response.json({ error: fetchErr.message }, { status: 500 })
  if (!current) return Response.json({ error: 'Quote not found' }, { status: 404 })
  if (!isQuoteStage(current.internal_status)) {
    return Response.json(
      { error: 'This quote has already moved on. Refresh the list.' },
      { status: 409 },
    )
  }
  const fromStatus = current.internal_status as string
  const hasLsp = !!current.agent_id || !!current.lsp_name?.trim() || !!current.lsp_email?.trim()

  const now = new Date().toISOString()

  // ── Assign (take it, or hand it to a teammate) ───────────────────────────
  if (body.action === 'assign') {
    const target = typeof body.producer_id === 'string' ? body.producer_id.trim() : ''
    if (!target) return Response.json({ error: 'Pick who should own this quote' }, { status: 400 })
    const team = await loadQuoteTeam(supabase)
    if (!team.some((m) => m.id === target)) {
      return Response.json({ error: 'That person does not work quote follow-ups.' }, { status: 400 })
    }
    const expected = body.expected_owner_id ?? null
    let q = supabase
      .from('cases')
      .update({ producer_id: target, updated_at: now })
      .eq('id', id)
      .in('internal_status', [...QUOTE_STAGES])
    q = expected ? q.eq('producer_id', expected) : q.is('producer_id', null)
    const { data: assigned, error } = await q.select('id').maybeSingle()
    if (error) return Response.json({ error: error.message }, { status: 500 })
    if (!assigned) {
      return Response.json(
        { error: 'Someone changed the owner of this quote a moment ago. Refresh the list.' },
        { status: 409 },
      )
    }
    return Response.json({ data: { case_id: id, producer_id: target } })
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
    let outcomeKey: keyof typeof OUTCOME_TEXT = outcome
    if (outcome === 'interested') {
      if (!isValidDate(body.follow_up_date) || body.follow_up_date < addDays(-1)) {
        return Response.json({ error: 'Pick a next follow-up date that is not in the past' }, { status: 400 })
      }
      updates.follow_up_date = body.follow_up_date
    } else if (outcome === 'move_forward' && body.start === 'now') {
      // Starting right now: no appointment to set. The case moves to "Working on
      // application completion" WITHOUT a submitted date: the app has not been
      // submitted yet. submitted_at is stamped when it actually goes to the
      // carrier (see the case route).
      toStatus = 'app_submitted'
      outcomeKey = 'move_forward_now'
    } else if (outcome === 'move_forward') {
      if (!isValidDate(body.appointment_date)) {
        return Response.json({ error: 'An appointment date is required' }, { status: 400 })
      }
      updates.appointment_date = body.appointment_date
      toStatus = 'appointment_set'
    } else {
      toStatus = 'not_interested'
    }
    touchLead = `${QUOTE_NOTE_PREFIX.reached}: ${OUTCOME_TEXT[outcomeKey]}`
  } else if (body.send_to_lsp === true) {
    // The operator chose to send it back to the LSP (never automatic). Same
    // result as the case page's Send to Re-Warm: stage lsp_contact_needed, no
    // follow-up date (the LSP re-engages).
    if (!hasLsp) {
      return Response.json(
        { error: 'This quote has no referring LSP on file, so it cannot be sent back.' },
        { status: 400 },
      )
    }
    toStatus = 'lsp_contact_needed'
    updates.follow_up_date = null
    touchLead = `${QUOTE_NOTE_PREFIX.notReached}: sent back to the LSP`
  } else {
    // Did not connect. Same result as the case page's No Contact button: stage
    // quote_no_contact ("Quote: Following Up"), next follow-up in 3 days.
    updates.follow_up_date = isValidDate(body.follow_up_date) ? body.follow_up_date : addDays(3)
    if (fromStatus !== 'quote_no_contact') toStatus = 'quote_no_contact'
    touchLead = QUOTE_NOTE_PREFIX.notReached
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
    .eq('internal_status', fromStatus)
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

  // Stage history is written by the database trigger on cases
  // (case_status_history_trigger), which also stamps status_entered_at. Do not
  // insert it here as well, or every move is recorded twice.

  return Response.json({ data: { case_id: id, status: toStatus ?? fromStatus } })
}
