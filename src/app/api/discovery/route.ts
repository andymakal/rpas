import type { NextRequest } from 'next/server'
import { validateCreate, type DiscoveryCreate } from '@/lib/discovery/rules'
import { createDiscovery, loadContext } from '@/lib/discovery/server'
import {
  authorizeDiscovery,
  errorResponse,
  isUuid,
  problems,
  readJson,
  todayUtc,
} from '@/lib/discovery/route-helpers'

/**
 * GET /api/discovery?case_id=  Everything the Discovery panel needs for one
 * referral: who it is about, the reasons list, discoveries and health entries
 * already recorded, and the person's policies.
 *
 * POST /api/discovery  Record a discovery (new information about this case).
 * Safe to repeat: the same client_request_id never saves twice.
 *
 * Internal admins only. The tables are server-only; this route is the gate.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const caseId = request.nextUrl.searchParams.get('case_id')
  if (!isUuid(caseId)) return Response.json({ error: 'A referral is required.' }, { status: 400 })
  try {
    return Response.json({ data: await loadContext(auth.db, caseId, todayUtc()) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(request: NextRequest) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const body = await readJson(request)
  if (!body) return Response.json({ error: 'Send the discovery as JSON.' }, { status: 400 })
  if (!isUuid(body.case_id) || !isUuid(body.client_request_id) || !isUuid(body.health_request_id)) {
    return Response.json({ error: 'The request is missing its ids. Reload the screen and try again.' }, { status: 400 })
  }
  // The author and the person covered come from the session and the case on the
  // server. Anything the browser claims about them is ignored.
  const input = body as unknown as DiscoveryCreate
  const errors = validateCreate(input, todayUtc())
  if (errors.length > 0) return problems(errors)
  try {
    const id = await createDiscovery(auth.db, input, auth.author)
    return Response.json({ data: { id } })
  } catch (e) {
    return errorResponse(e)
  }
}
