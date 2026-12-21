import type { NextRequest } from 'next/server'
import { validatePayload, type DiscoveryPayload } from '@/lib/discovery/rules'
import { correctDiscovery } from '@/lib/discovery/server'
import {
  authorizeDiscovery,
  errorResponse,
  isUuid,
  problems,
  readJson,
  todayUtc,
} from '@/lib/discovery/route-helpers'

/**
 * PATCH /api/discovery/[id]  A CORRECTION: fix an entry that was typed wrongly.
 * It edits that discovery in place and stamps who and when. It never creates a
 * new dated entry (new information is POST /api/discovery/observations). Health
 * answers are corrected as health entries, not here, and the kind is fixed.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeDiscovery()
  if (!auth.ok) return auth.response
  const { id } = await params
  if (!isUuid(id)) return Response.json({ error: 'Unknown discovery.' }, { status: 400 })
  const body = await readJson(request)
  if (!body) return Response.json({ error: 'Send the correction as JSON.' }, { status: 400 })
  const payload = { ...body, health: null } as unknown as DiscoveryPayload
  const errors = validatePayload(payload, todayUtc())
  if (errors.length > 0) return problems(errors)
  try {
    await correctDiscovery(auth.db, id, payload, auth.author)
    return Response.json({ data: { id } })
  } catch (e) {
    return errorResponse(e)
  }
}
