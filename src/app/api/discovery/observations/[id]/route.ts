import type { NextRequest } from 'next/server'
import { validateHealthPayload, type HealthFacts } from '@/lib/discovery/rules'
import { correctObservation } from '@/lib/discovery/server'
import {
  authorizeDiscovery,
  errorResponse,
  isUuid,
  problems,
  readJson,
  todayUtc,
} from '@/lib/discovery/route-helpers'

/**
 * PATCH /api/discovery/observations/[id]  A CORRECTION: the entry was typed
 * wrongly ("I put 240, it is really 260"). Edits that entry in place and stamps
 * who and when. It never adds a new dated entry.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const { id } = await params
  if (!isUuid(id)) return Response.json({ error: 'Unknown entry.' }, { status: 400 })
  const body = await readJson(request)
  if (!body || !body.health || typeof body.health !== 'object') {
    return Response.json({ error: 'Send the corrected health answers.' }, { status: 400 })
  }
  const health = body.health as HealthFacts
  const errors = validateHealthPayload(health, todayUtc())
  if (errors.length > 0) return problems(errors)
  try {
    await correctObservation(auth.db, id, health, auth.author)
    return Response.json({ data: { id } })
  } catch (e) {
    return errorResponse(e)
  }
}
