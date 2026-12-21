/**
 * Shared by every discovery API route: prove the caller is an internal admin,
 * work out who they are for the author stamp (from the verified session, never
 * the request body), and turn errors into plain JSON responses.
 */
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DiscoveryError, resolveAuthorName, type Author } from './server'
import type { FieldError } from './rules'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v)
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

export type Authorized =
  | { ok: true; db: SupabaseClient; author: Author }
  | { ok: false; response: Response }

export async function authorizeDiscovery(): Promise<Authorized> {
  const auth = await requireInternalAdmin()
  if (!auth.ok) {
    return { ok: false, response: Response.json({ error: auth.error }, { status: auth.status }) }
  }
  const session = await createClient()
  const {
    data: { user },
  } = await session.auth.getUser()
  if (!user) return { ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  const db = createAdminClient()
  const name = await resolveAuthorName(db, user.id, user.email ?? null)
  return { ok: true, db, author: { id: user.id, name } }
}

export function problems(errors: FieldError[]): Response {
  return Response.json({ error: errors[0]?.message ?? 'Check the answers and try again.', errors }, { status: 400 })
}

export function errorResponse(e: unknown): Response {
  if (e instanceof DiscoveryError) return Response.json({ error: e.message }, { status: e.status })
  console.error('[discovery] unexpected', e instanceof Error ? e.name : 'unknown')
  return Response.json({ error: 'Something went wrong. Nothing was lost; try again.' }, { status: 500 })
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}
