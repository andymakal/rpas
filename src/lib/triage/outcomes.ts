/**
 * What a triage call can decide, shared by the screen and its route.
 *
 * The four outcomes of a reached call (Bob's settled model) mean, in Triage:
 *   advance  yes: set an appointment with a producer, or hand the producer a
 *            quote request (a producer conversation with no fixed time)
 *   decline  no: not interested; close it out with a reason
 *   defer    later: call back on a real date
 *   divert   something else: they are an existing customer with a service need
 *
 * Client-safe: no server imports.
 */

/** lost_reasons rows a reached "no" can use. Wrong number and never-responded
 * belong to a call that did not connect, so they are not offered here. */
export const TRIAGE_DECLINE_CONTEXT = 'triage'
export const TRIAGE_DECLINE_CODES = ['triage_called_back_ni', 'triage_has_coverage'] as const

export type TriageAction =
  | 'not_reached'
  | 'appointment'
  | 'quote_request'
  | 'declined'
  | 'later'
  | 'other_service'

/** The stage each outcome moves the case to. Later and not-reached stay in Triage. */
export const TRIAGE_STAGE_AFTER: Record<TriageAction, string | null> = {
  not_reached: null,
  later: null,
  appointment: 'appointment_set',
  quote_request: 'quote_requested',
  declined: 'not_interested',
  other_service: 'existing_service',
}