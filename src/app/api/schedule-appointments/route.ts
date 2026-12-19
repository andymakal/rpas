import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireInternalAdmin } from '@/lib/stewardship/auth'
import { resolveProducerForUser } from '@/lib/capabilities/resolve'
import { loadAppointmentRequests } from '@/lib/appointments/requests'
import { normalizePhoneInput } from '@/lib/contact-input'
import { OFFICE_CALLBACK_PHONE } from '@/lib/constants/office-callback'

/**
 * GET /api/schedule-appointments
 *
 * The live list of customers who need an appointment set (see
 * src/lib/appointments/requests.ts), plus who an appointment can be with. It is
 * a shared queue: nobody owns an item, and the work reservation keeps two people
 * off the same customer. Read-only.
 */
export async function GET() {
  const auth = await requireInternalAdmin()
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })
  const sessionClient = await createClient()
  const { data: { user } } = await sessionClient.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const producer = await resolveProducerForUser(user.id)
  if (!producer) {
    return Response.json(
      { error: 'Your account has no team member profile, so it has no appointments to schedule.' },
      { status: 403 },
    )
  }
  try {
    const list = await loadAppointmentRequests(createAdminClient())
    // Who is calling, for the follow-up scripts: the caller's first name and the
    // office callback number (never a personal number), the same caller identity
    // the servicing-agent call uses.
    const office = normalizePhoneInput(OFFICE_CALLBACK_PHONE)
    const caller = {
      first_name: (producer.first_name ?? '').trim() || null,
      callback_phone: office.status === 'valid' ? office.value : null,
    }
    return Response.json({ data: { ...list, producer_id: producer.id, caller } })
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Could not load the appointments to schedule.' },
      { status: 500 },
    )
  }
}
