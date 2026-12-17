import { createAdminClient } from '@/lib/supabase/admin'
import { NextRequest } from 'next/server'

/**
 * POST /api/household-contacts/[id]/promote
 *
 * Promotes a household contact to a full customer record.
 * - Copies name, DOB, phone, email into a new customers row
 * - Links the new customer into the existing household group
 * - If open_case is true, opens a triage case for the new customer
 * - Deletes the household_contacts row
 *
 * Body: { open_case: boolean }
 * Returns: { customer_id, case_id? }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = createAdminClient()

  let body: { open_case?: boolean } = {}
  try { body = await request.json() } catch { /* open_case defaults to false */ }

  const openCase = body.open_case === true

  // Fetch the contact
  const { data: contact } = await supabase
    .from('household_contacts')
    .select('*')
    .eq('id', id)
    .single()

  if (!contact) return Response.json({ error: 'Contact not found' }, { status: 404 })

  // Look up agency_id from the household group
  const { data: group } = await supabase
    .from('customer_groups')
    .select('id, agency_id')
    .eq('id', contact.customer_group_id)
    .single()

  const agencyId: string | null = (group as { agency_id?: string | null } | null)?.agency_id ?? null

  const now = new Date().toISOString()

  // Create the customer record
  const { data: newCustomer, error: custErr } = await supabase
    .from('customers')
    .insert({
      first_name:     contact.first_name,
      last_name:      contact.last_name   ?? null,
      phone:          contact.phone       ?? null,
      email:          contact.email       ?? null,
      date_of_birth:  contact.date_of_birth ?? null,
      customer_group_id: contact.customer_group_id,
      agency_id:      agencyId,
      is_test:        false,
      updated_at:     now,
    })
    .select('id')
    .single()

  if (custErr || !newCustomer) {
    console.error('promote contact: customer insert error:', custErr)
    return Response.json({ error: 'Failed to create customer record' }, { status: 500 })
  }

  // Open a triage case if requested
  let caseId: string | null = null
  if (openCase) {
    const { data: newCase, error: caseErr } = await supabase
      .from('cases')
      .insert({
        customer_id:     newCustomer.id,
        agency_id:       agencyId,
        internal_status: 'triage',
        lead_source:     'agency_referral',
        is_test:         false,
      })
      .select('id')
      .single()

    if (caseErr || !newCase) {
      console.error('promote contact: case insert error:', caseErr)
      // Customer was created — don't roll back, just report
      return Response.json({ error: 'Customer created but case creation failed', customer_id: newCustomer.id }, { status: 500 })
    }
    caseId = newCase.id
  }

  // Delete the contact row (now superseded by the customer record)
  await supabase
    .from('household_contacts')
    .delete()
    .eq('id', id)

  return Response.json({ customer_id: newCustomer.id, case_id: caseId ?? undefined })
}
