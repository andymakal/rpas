/**
 * Quote Follow-Up: what we can honestly say about how a quote was delivered.
 *
 * Right Path has NO structured field for "spoke with the customer", "quote
 * sent", or "emailed with no customer contact". The only evidence is the contact
 * log (`case_touches`: a touch type plus free-text notes) and, for newer cases,
 * the stage the case came from. So this module reads that evidence and returns a
 * plain-language read for the operator. It is a hint, never a recorded fact, and
 * the label says so.
 *
 * Going forward, the Quote Follow-Up workflow writes its own outcome into the
 * touch note with a fixed prefix (see QUOTE_NOTE_PREFIX), which this module
 * recognizes as certain. That is how the record becomes reliable over time
 * without a schema change.
 *
 * Pure module (no server imports) so the client and the tests can use it.
 */

export type QuoteContactKind = 'spoke' | 'attempted' | 'email_text' | 'none'

export interface QuoteTouch {
  touch_type: string
  notes: string | null
}

/** Prefix the workflow puts on the touch note it writes. A note that starts with
 * the reached prefix is a recorded conversation (not a guess). */
export const QUOTE_NOTE_PREFIX = {
  reached: 'Quote follow-up (reached)',
  notReached: 'Quote follow-up (not reached)',
} as const

/** Language in a call note that says a conversation happened. */
const SPOKE = /\b(spoke|speak|talked|talk(ed)? to|reached|discussed|went over|answered|picked up|on the phone)\b/i
/** Language that says the call did NOT connect. Checked first: "left vm" beats
 * any "spoke" wording elsewhere in the same note. */
const NO_CONNECT =
  /\b(no answer|not answer|didn'?t answer|did not answer|no one answered|left (a )?(message|vm|voicemail)|lvm|l\/m|lm|voicemail|vm|busy|wrong number|disconnected)\b/i

export interface QuoteContactRead {
  kind: QuoteContactKind
  /** Short operator-facing label. */
  label: string
  /** One line saying what the read is based on (and that it is a read). */
  basis: string
}

export const QUOTE_CONTACT_LABEL: Record<QuoteContactKind, string> = {
  spoke: 'Spoke with the customer',
  attempted: 'Called, no conversation on record',
  email_text: 'Email or text only',
  none: 'No contact on record',
}

/**
 * Classify how contact has gone on a quote.
 *
 * @param touches    The case's contact log (any order).
 * @param enteredFrom The stage the case was in just before it became `quoted`,
 *   when status history has it. A case that came from `appointment_set` had a
 *   real conversation (the appointment was made with the customer).
 */
export function classifyQuoteContact(
  touches: QuoteTouch[],
  enteredFrom: string | null = null,
): QuoteContactRead {
  const recordedReached = touches.some(
    (t) => (t.notes ?? '').startsWith(QUOTE_NOTE_PREFIX.reached),
  )
  if (recordedReached) {
    return {
      kind: 'spoke',
      label: QUOTE_CONTACT_LABEL.spoke,
      basis: 'Recorded in a quote follow-up call.',
    }
  }

  const spokeByNote = touches.some((t) => {
    if (t.touch_type !== 'call') return false
    const n = t.notes ?? ''
    return SPOKE.test(n) && !NO_CONNECT.test(n)
  })
  if (spokeByNote) {
    return {
      kind: 'spoke',
      label: QUOTE_CONTACT_LABEL.spoke,
      basis: 'A call note says we spoke. Read from notes, not a recorded field.',
    }
  }

  if (enteredFrom === 'appointment_set') {
    return {
      kind: 'spoke',
      label: QUOTE_CONTACT_LABEL.spoke,
      basis: 'The quote followed a set appointment. Read from stage history.',
    }
  }

  const attempted = touches.some(
    (t) => t.touch_type === 'call' || t.touch_type === 'voicemail' || t.touch_type === 'missed_appointment',
  )
  if (attempted) {
    return {
      kind: 'attempted',
      label: QUOTE_CONTACT_LABEL.attempted,
      basis: 'Calls or voicemails are logged, but none say we reached them.',
    }
  }

  const written = touches.some((t) => t.touch_type === 'email' || t.touch_type === 'text')
  if (written) {
    return {
      kind: 'email_text',
      label: QUOTE_CONTACT_LABEL.email_text,
      basis: 'Only emails or texts are logged, with no conversation.',
    }
  }

  return {
    kind: 'none',
    label: QUOTE_CONTACT_LABEL.none,
    basis: 'No contact is logged on this quote.',
  }
}

/** How a quote relates to the signed-in person. */
export type QuoteOwnership = 'mine' | 'unowned' | 'other'

export function ownershipOf(
  producerId: string | null,
  myProducerId: string,
): QuoteOwnership {
  if (!producerId) return 'unowned'
  return producerId === myProducerId ? 'mine' : 'other'
}

/**
 * Order a worklist: the longest-overdue follow-up first, then the oldest quote.
 * A quote with no follow-up date sorts after dated ones (it is not due by date),
 * oldest first. Stable and pure.
 */
export function compareQuotesForWork(
  a: { follow_up_date: string | null; quoted_at: string | null },
  b: { follow_up_date: string | null; quoted_at: string | null },
): number {
  if (a.follow_up_date && b.follow_up_date) {
    if (a.follow_up_date !== b.follow_up_date) return a.follow_up_date < b.follow_up_date ? -1 : 1
  } else if (a.follow_up_date) {
    return -1
  } else if (b.follow_up_date) {
    return 1
  }
  const qa = a.quoted_at ?? ''
  const qb = b.quoted_at ?? ''
  if (qa === qb) return 0
  return qa < qb ? -1 : 1
}
