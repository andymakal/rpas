import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { loadTriageWorklist } from '@/lib/triage/worklist'
import { loadEligiblePeople } from '@/lib/appointments/eligibility'
import { loadQuoteTeam } from '@/lib/quote-follow-up/worklist'
import { TRIAGE_DECLINE_CONTEXT, TRIAGE_DECLINE_CODES } from '@/lib/triage/outcomes'
import { normalizePhoneInput } from '@/lib/contact-input'
import { OFFICE_CALLBACK_PHONE } from '@/lib/constants/office-callback'

/**
 * GET /api/triage-queue
 *
 * The live Triage list (see src/lib/triage/worklist.ts) plus what the call
 * needs: who an appointment can be with, which producers prepare quotes, the
 * reasons for closing a referral out, and who is calling (for the scripts).
 * A shared queue: nobody owns an item. Read-only.
 */
export async function GET() {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })
  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const producer = await resolveProducerForUser(user.id)
  if (!producer) {
    return Response.json(
      { error: 'Your account has no team member profile, so it has no triage calls.' },
      { status: 403 },
    )
  }
  try {
    const supabase = createAdminClient()
    const [list, team, quoteTeam, reasons] = await Promise.all([
      loadTriageWorklist(supabase),
      loadEligiblePeople(supabase, 'life_review'),
      loadQuoteTeam(supabase),
      supabase
        .from('lost_reasons')
        .select('id, internal_code, agency_label, sort_order')
        .eq('context', TRIAGE_DECLINE_CONTEXT)
        .in('internal_code', [...TRIAGE_DECLINE_CODES])
        .order('sort_order'),
    ])
    if (reasons.error) throw new Error(`Triage reasons read failed: ${reasons.error.message}`)
    // Producers who prepare quotes first; everyone routed to quotes if none are primary.
    const quoters = quoteTeam.filter((m) => m.primary)
    const office = normalizePhoneInput(OFFICE_CALLBACK_PHONE)
    return Response.json({
      data: {
        ...list,
        team,
        quoters: (quoters.length > 0 ? quoters : quoteTeam).map((m) => ({ id: m.id, name: m.name })),
        decline_reasons: (reasons.data ?? []).map((r) => ({ id: r.id as string, label: r.agency_label as string })),
        producer_id: producer.id,
        caller: {
          first_name: (producer.first_name ?? '').trim() || null,
          callback_phone: office.status === 'valid' ? office.value : null,
        },
      },
    })
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Could not load the triage list.' },
      { status: 500 },
    )
  }
}