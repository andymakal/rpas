import type { NextRequest } from 'next/server'
import { validateObservationCreate, type ObservationCreate } from '@/lib/discovery/rules'
import { createObservation } from '@/lib/discovery/server'
import {
  authorizeDiscovery,
  errorResponse,
  isUuid,
  problems,
  readJson,
  todayUtc,
} from '@/lib/discovery/route-helpers'

/**
 * POST /api/discovery/observations  NEW INFORMATION about a person's health:
 * adds a new dated entry and keeps the earlier ones ("they were 240 lb, now 190").
 * A fix to a wrongly typed entry is PATCH /api/discovery/observations/[id].
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const body = await readJson(request)
  if (!body) return Response.json({ error: 'Send the health answers as JSON.' }, { status: 400 })
  if (!isUuid(body.customer_id) || !isUuid(body.client_request_id)) {
    return Response.json({ error: 'The request is missing its ids. Reload the screen and try again.' }, { status: 400 })
  }
  if (body.discovery_id != null && !isUuid(body.discovery_id)) {
    return Response.json({ error: 'Unknown discovery.' }, { status: 400 })
  }
  const input = {
    client_request_id: body.client_request_id,
    customer_id: body.customer_id,
    discovery_id: (body.discovery_id as string | null | undefined) ?? null,
    source: body.source,
    health: body.health,
  } as unknown as ObservationCreate
  if (!input.health || typeof input.health !== 'object') {
    return Response.json({ error: 'Enter at least one health answer.' }, { status: 400 })
  }
  const errors = validateObservationCreate(input, todayUtc())
  if (errors.length > 0) return problems(errors)
  try {
    const id = await createObservation(auth.db, input, auth.author)
    return Response.json({ data: { id } })
  } catch (e) {
    return errorResponse(e)
  }
}
