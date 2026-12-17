import { createAdminClient } from '@/lib/supabase/admin'
import { NextRequest } from 'next/server'
import { normalizePhone } from '@/lib/fmt'

const RELATIONSHIPS = new Set([
  'Spouse', 'Domestic Partner', 'Child', 'Grandchild',
  'Parent', 'Grandparent', 'Sibling',
  'Beneficiary', 'Trusted Contact', 'Other',
])

const PATCHABLE = new Set([
  'first_name', 'last_name', 'relationship',
  'date_of_birth', 'phone', 'email', 'notes',
])

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = createAdminClient()

  let body: Record<string, unknown> = {}
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const patch: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(body)) {
    if (!PATCHABLE.has(k)) continue
    if (k === 'relationship' && v !== null && v !== '' && !RELATIONSHIPS.has(v as string)) {
      return Response.json({ error: 'Invalid relationship value' }, { status: 400 })
    }
    if (k === 'phone') {
      patch[k] = (v as string)?.trim()
        ? (normalizePhone(v as string) ?? (v as string).trim())
        : null
    } else if (k === 'email') {
      patch[k] = (v as string)?.trim().toLowerCase() || null
    } else if (typeof v === 'string') {
      patch[k] = v.trim() || null
    } else {
      patch[k] = v
    }
  }

  if (Object.keys(patch).length === 0) {
    return Response.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('household_contacts')
    .update(patch)
    .eq('id', id)
    .select()
    .single()

  if (error)  return Response.json({ error: error.message }, { status: 500 })
  if (!data)  return Response.json({ error: 'Not found' },   { status: 404 })

  return Response.json({ data })
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = createAdminClient()

  const { error } = await supabase
    .from('household_contacts')
    .delete()
    .eq('id', id)

  if (error) return Response.json({ error: error.message }, { status: 500 })
  return new Response(null, { status: 204 })
}
