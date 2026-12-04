import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveCapabilityProfile } from '@/lib/capabilities/resolve'
import {
  isQuoteScope,
  loadQuoteTeam,
  loadQuoteWorklist,
  type QuoteScope,
} from '@/lib/quote-follow-up/worklist'

/**
 * GET /api/quote-follow-up?scope=mine|unassigned|assigned&owner=<producer id>
 *
 * The live Quote Follow-Up worklist: every non-test case at the `quoted` stage,
 * shaped for the workflow screen (customer contact, quote details, the contact
 * read, and recent contact log). Read-only.
 *
 * Views:
 *   mine        my own quotes
 *   unassigned  quotes nobody owns
 *   assigned    quotes a teammate owns; `owner` narrows to one teammate
 *               (e.g. Dulce helping Tyler)
 *
 * `scope` is optional. When omitted, the screen opens on my quotes; if I have
 * none, on the unassigned ones; if there are none of those either, on the
 * assigned ones. The response carries the counts for every view, the per-teammate
 * counts, and the view actually used.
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

  const sp = request.nextUrl.searchParams
  const requested = sp.get('scope')
  const explicit: QuoteScope | null = isQuoteScope(requested) ? requested : null
  const ownerParam = sp.get('owner')?.trim() || null

  try {
    const supabase = createAdminClient()
    let scope: QuoteScope = explicit ?? 'mine'
    const ownerId = scope === 'assigned' ? ownerParam : null
    const [first, team] = await Promise.all([
      loadQuoteWorklist(supabase, { producerId: profile.producerId, scope, ownerId }),
      loadQuoteTeam(supabase),
    ])
    let worklist = first
    // Default view: mine, then unassigned, then assigned.
    if (!explicit && worklist.counts.mine === 0) {
      scope = worklist.counts.unowned > 0 ? 'unassigned' : 'assigned'
      worklist = await loadQuoteWorklist(supabase, { producerId: profile.producerId, scope })
    }
    return Response.json({
      data: {
        scope,
        owner_id: scope === 'assigned' ? ownerId : null,
        producer_id: profile.producerId,
        items: worklist.items,
        counts: worklist.counts,
        owners: worklist.owners,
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
