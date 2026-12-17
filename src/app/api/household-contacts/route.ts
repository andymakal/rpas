import { createAdminClient } from '@/lib/supabase/admin'
import { NextRequest } from 'next/server'
import { normalizePhone } from '@/lib/fmt'

const RELATIONSHIPS = new Set([
  'Spouse', 'Domestic Partner', 'Child', 'Grandchild',
  'Parent', 'Grandparent', 'Sibling',
  'Beneficiary', 'Trusted Contact', 'Other',
])

/**
 * POST /api/household-contacts
 *
 * Creates a household contact (non-customer person) attached to the same
 * customer_group as the given customer. If the customer has no group yet,
 * one is created for them.
 *
 * Body: { customer_id, first_name, last_name?, relationship?, date_of_birth?,
 *         phone?, email?, notes? }
 */
export async function POST(request: NextRequest) {
  const supabase = createAdminClient()

  let body: {
    customer_id?:   string
    first_name?:    string
    last_name?:     string
    relationship?:  string
    date_of_birth?: string
    phone?:         string
    email?:         string
    notes?:         string
  } = {}
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { customer_id, first_name, last_name, relationship, date_of_birth, phone, email, notes } = body

  if (!customer_id)       return Response.json({ error: 'customer_id is required' }, { status: 400 })
  if (!first_name?.trim()) return Response.json({ error: 'first_name is required' }, { status: 400 })
  if (relationship && !RELATIONSHIPS.has(relationship)) {
    return Response.json({ error: 'Invalid relationship value' }, { status: 400 })
  }

  // Fetch customer to resolve/create household group
  const { data: customer } = await supabase
    .from('customers')
    .select('id, customer_group_id, agency_id')
    .eq('id', customer_id)
    .single()

  if (!customer) return Response.json({ error: 'Customer not found' }, { status: 404 })

  let groupId = customer.customer_group_id as string | null
  if (!groupId) {
    const now = new Date().toISOString()
    const { data: grp, error: grpErr } = await supabase
      .from('customer_groups')
      .insert({ agency_id: (customer as { agency_id?: string | null }).agency_id ?? null, updated_at: now })
      .select('id')
      .single()
    if (grpErr || !grp) {
      console.error('household-contacts: group create error:', grpErr)
      return Response.json({ error: 'Failed to create household group' }, { status: 500 })
    }
    groupId = grp.id
    await supabase
      .from('customers')
      .update({ customer_group_id: groupId, updated_at: now })
      .eq('id', customer_id)
  }

  const normalizedPhone = phone?.trim() ? (normalizePhone(phone) ?? phone.trim()) : null

  const { data: contact, error: contactErr } = await supabase
    .from('household_contacts')
    .insert({
      customer_group_id: groupId,
      first_name:   first_name.trim(),
      last_name:    last_name?.trim()           || null,
      relationship: relationship                 || null,
      date_of_birth: date_of_birth              || null,
      phone:        normalizedPhone,
      email:        email?.trim().toLowerCase()  || null,
      notes:        notes?.trim()               || null,
    })
    .select()
    .single()

  if (contactErr || !contact) {
    console.error('household-contacts: insert error:', contactErr)
    return Response.json({ error: 'Failed to create contact' }, { status: 500 })
  }

  return Response.json({ data: contact }, { status: 201 })
}
