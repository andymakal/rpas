import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveCapabilityProfile } from '@/lib/capabilities/resolve'
import { loadQuoteWorklist, loadQuoteTeam, type QuoteScope } from '@/lib/quote-follow-up/worklist'

/**
 * GET /api/quote-follow-up?scope=mine|all
 *
 * The live Quote Follow-Up worklist: every non-test case at the `quoted` stage,
 * shaped for the workflow screen (customer contact, quote details, the contact
 * read, and recent contact log). Read-only.
 *
 * `scope` is optional. When omitted the server picks the caller's natural view:
 * people for whom Quote Follow-Up is a PRIMARY responsibility start on their own
 * quotes ('mine'); everyone else (support) starts on 'all'. The response always
 * carries the counts for all three groupings and the scope it actually used, so
 * the screen can offer both views.
 */
export async function GET(request: NextRequest) {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const profile = await resolveCapabilityProfile(user.id)
  if (!profile) {
    return Response.json(
      { error: 'Your account has no team member profile, so it has no quotes to follow up.' },
      { status: 403 },
    )
  }

  const requested = request.nextUrl.searchParams.get('scope')
  const isPrimary = profile.eligibilities.some(
    (e) => e.workFunction === 'quote_follow_up' && e.assignment === 'primary',
  )
  const scope: QuoteScope =
    requested === 'mine' || requested === 'all' ? requested : isPrimary ? 'mine' : 'all'

  try {
    const supabase = createAdminClient()
    const [worklist, team] = await Promise.all([
      loadQuoteWorklist(supabase, { producerId: profile.producerId, scope }),
      loadQuoteTeam(supabase),
    ])
    return Response.json({
      data: {
        scope,
        producer_id: profile.producerId,
        items: worklist.items,
        counts: worklist.counts,
        team,
      },
    })
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Could not load the quotes.' },
      { status: 500 },
    )
  }
}
