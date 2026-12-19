/**
 * bookAppointment: the client-side call that puts an appointment on a
 * producer's calendar. It is the one place a screen books a customer
 * appointment, so every workflow (a 1035 review, a referral the agency called, a
 * follow-up after an appointment) gets the same behavior:
 *
 *   - the time is stated on the CUSTOMER'S clock and resolved to an absolute
 *     instant on the server (never a bare wall-clock time);
 *   - the double-booking guard runs against the producer's calendar;
 *   - the appointment references the workflow that asked for it (sourceType and
 *     sourceId) without that workflow owning it;
 *   - the .ics invite is handed back to send from Outlook (Right Path never
 *     sends email), and downloaded here.
 *
 * It does only the booking. What the workflow records afterward (history, the
 * next state) belongs to the caller. Browser-only (it downloads the invite).
 */
export interface BookAppointmentInput {
  customerId: string
  /** Customer-clock date, YYYY-MM-DD. */
  date: string
  /** Customer-clock time, HH:MM. */
  clock: string
  /** The producer the appointment is WITH. */
  producerId: string
  durationMinutes?: number
  /** The workflow that asked for it, a non-owning reference. */
  sourceType?: string
  sourceId?: string
  title?: string
  notes?: string
  /** Where it happens: a phone number for a call, an address, a link. */
  location?: string
}

export type BookAppointmentResult =
  | { ok: true; appointmentId: string; zoneAmbiguous: boolean }
  | { ok: false; error: string }

export async function bookAppointment(input: BookAppointmentInput): Promise<BookAppointmentResult> {
  try {
    const res = await fetch('/api/calendar/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_id: input.customerId,
        date: input.date,
        clock: input.clock,
        producer_id: input.producerId,
        duration_minutes: input.durationMinutes,
        source_type: input.sourceType,
        source_id: input.sourceId,
        title: input.title,
        notes: input.notes,
        location: input.location,
      }),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, error: json?.error ?? 'Could not save the appointment.' }
    const data = json?.data
    if (data?.ics) {
      const a = document.createElement('a')
      a.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(data.ics)}`
      a.download = data.ics_filename ?? 'appointment.ics'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }
    return { ok: true, appointmentId: data.appointment_id as string, zoneAmbiguous: !!data.zone_ambiguous }
  } catch {
    return { ok: false, error: 'Could not reach the server to save the appointment.' }
  }
}

/** Appointment lengths a scheduler can pick, in minutes. */
export const APPOINTMENT_LENGTHS = [15, 30, 45, 60, 90] as const
export const DEFAULT_APPOINTMENT_MINUTES = 30
