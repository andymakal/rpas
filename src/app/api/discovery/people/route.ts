import type { NextRequest } from 'next/server'
import { addHouseholdPerson } from '@/lib/discovery/server'
import { authorizeDiscovery, errorResponse, isUuid, readJson } from '@/lib/discovery/route-helpers'

/**
 * POST /api/discovery/people  Add someone to the referred person's household
 * (a spouse, a child) so a discovery can be taken for them. Creates a light
 * customer record only; it does not open a case. Safe to repeat.
 *
 * Internal admins only.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const body = await readJson(request)
  if (!body || !isUuid(body.case_id)) {
    return Response.json({ error: 'A referral is required.' }, { status: 400 })
  }
  try {
    const person = await addHouseholdPerson(auth.db, {
      case_id: body.case_id,
      first_name: typeof body.first_name === 'string' ? body.first_name : '',
      last_name: typeof body.last_name === 'string' ? body.last_name : '',
      relationship: typeof body.relationship === 'string' ? body.relationship : '',
    })
    return Response.json({ data: person })
  } catch (e) {
    return errorResponse(e)
  }
}