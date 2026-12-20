import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { screenFromPath } from '@/lib/usage/screen-path'

/**
 * POST /api/screen-visits  { path }
 *
 * Record that the signed-in employee opened an internal screen. The path is
 * normalized to a screen pattern (record ids and query strings removed) before it
 * is stored, so the log never holds a customer or project id. Only a signed-in
 * user can write; the row is attributed to that user from the verified session,
 * never from the request body.
 *
 * A failure is logged on the server and returned as an error status so it shows
 * up in the Vercel logs; the browser treats the call as best effort and never
 * blocks the employee's work on it.
 */
export async function POST(request: NextRequest) {
  const sessionClient = await createClient()
  const { data: { user }, error: authError } = await sessionClient.auth.getUser()
  if (authError || !user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { path?: unknown }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const screen = screenFromPath(body.path)
  if (!screen) {
    return Response.json({ data: { logged: false } })
  }

  const admin = createAdminClient()
  const { error } = await admin.from('screen_visits').insert({
    user_id: user.id,
    user_email: user.email ?? null,
    screen,
  })
  if (error) {
    console.error('screen-visits insert error:', error)
    return Response.json({ error: 'Could not record the visit.' }, { status: 500 })
  }
  return Response.json({ data: { logged: true } })
}
