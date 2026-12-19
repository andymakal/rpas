import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'

const NOTE_COLUMNS = 'id, section, author_name, body, created_at, edited_at, edited_by_name'

async function staffName(userId: string): Promise<string> {
  const { data } = await createAdminClient()
    .from('staff_profiles')
    .select('display_name')
    .eq('id', userId)
    .maybeSingle()
  return data?.display_name ?? 'Staff'
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  let body: { body?: string }
  try { body = await request.json() }
  catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const text = body.body?.trim()
  if (!text) return Response.json({ error: 'Note body is required' }, { status: 400 })

  const supabase = createAdminClient()
  const { data: note, error: readError } = await supabase
    .from('customer_notes')
    .select(`${NOTE_COLUMNS}, original_body`)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()

  if (readError) return Response.json({ error: readError.message }, { status: 500 })
  if (!note)     return Response.json({ error: 'Note not found' }, { status: 404 })

  const { original_body, ...current } = note
  if (text === current.body) return Response.json({ data: current })

  const { data, error } = await supabase
    .from('customer_notes')
    .update({
      body:           text,
      original_body:  original_body ?? current.body,
      edited_at:      new Date().toISOString(),
      edited_by_name: await staffName(auth.userId),
    })
    .eq('id', id)
    .select(NOTE_COLUMNS)
    .single()

  if (error) return Response.json({ error: error.message }, { status: 500 })
  return Response.json({ data })
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })

  const { data, error } = await createAdminClient()
    .from('customer_notes')
    .update({
      deleted_at:      new Date().toISOString(),
      deleted_by_name: await staffName(auth.userId),
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()

  if (error) return Response.json({ error: error.message }, { status: 500 })
  if (!data) return Response.json({ error: 'Note not found' }, { status: 404 })
  return new Response(null, { status: 204 })
}
