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
 * `scope` is optional. When omitted, everyone starts on their own quotes ('mine')
 * unless they have none, in which case they start on 'all'. The response always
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
  const explicit: QuoteScope | null = requested === 'mine' || requested === 'all' ? requested : null

  try {
    const supabase = createAdminClient()
    let scope: QuoteScope = explicit ?? 'mine'
    const [first, team] = await Promise.all([
      loadQuoteWorklist(supabase, { producerId: profile.producerId, scope }),
      loadQuoteTeam(supabase),
    ])
    let worklist = first
    // Default view: my quotes, falling back to all quotes when I have none.
    if (!explicit && worklist.counts.mine === 0) {
      scope = 'all'
      worklist = await loadQuoteWorklist(supabase, { producerId: profile.producerId, scope })
    }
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
