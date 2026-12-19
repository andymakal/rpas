/**
 * Prepared email: the ONE way a Right Path screen hands an email to Outlook.
 *
 * Right Path never sends email itself. A screen prepares the email (who it goes
 * to, who is copied, subject, body) and opens it in the employee's mail program,
 * which adds their signature; the employee sends it. Every screen that opens a
 * prepared email uses this shape, the PreparedEmailButton Lego, and the same
 * copy rule, so an email works the same wherever it appears.
 *
 * The copy rule for an email to a CUSTOMER: copy the customer's LSP and the
 * customer's agency (when we have their email addresses), to keep the agency up
 * to date with what we are doing for their customer. The addresses are loaded on
 * the server (src/lib/email/email-copies.ts) and travel with the item; this
 * module only shapes and opens the email. An email to anyone else (a carrier)
 * carries no copies unless the screen supplies them.
 *
 * Client-safe: no server imports.
 */
import { buildMailto } from '@/lib/templates'

export interface PreparedEmail {
  /** Who it goes to. Null or blank opens a draft with no recipient. */
  to: string | null
  /** Who is copied. Empty for none. */
  cc: string[]
  subject: string
  body: string
}

/** Copies, cleaned: trimmed, lowercased, no duplicates, never the recipient. */
export function cleanCopies(to: string | null, cc: readonly (string | null | undefined)[]): string[] {
  const recipient = (to ?? '').trim().toLowerCase()
  const out: string[] = []
  for (const raw of cc) {
    const a = (raw ?? '').trim().toLowerCase()
    if (!a || a === recipient || out.includes(a)) continue
    out.push(a)
  }
  return out
}

/** Build a prepared email to a customer, with that customer's copies applied. */
export function customerEmail(args: {
  to: string | null
  copies: readonly string[] | null | undefined
  subject: string
  body: string
}): PreparedEmail {
  return { to: args.to, cc: cleanCopies(args.to, args.copies ?? []), subject: args.subject, body: args.body }
}

/** The mailto: link for a prepared email. */
export function preparedEmailHref(email: PreparedEmail): string {
  return buildMailto(email.to, email.subject, email.body, email.cc)
}

/**
 * Open a prepared email in the mail program WITHOUT navigating the app: a
 * transient anchor click hands the mailto: to the mail program while the page
 * keeps running, so the worker can always get back to My Work afterward (a
 * window.location assignment can leave the page stuck when the hand-off stalls).
 */
export function openPreparedEmail(email: PreparedEmail): void {
  openMailtoLink(preparedEmailHref(email))
}

/** Open any mailto: link the same safe way. Guarded for server rendering. */
export function openMailtoLink(mailto: string): void {
  if (typeof document === 'undefined') return
  const a = document.createElement('a')
  a.href = mailto
  // No target/_blank: a mailto in a new tab leaves an empty tab behind in some
  // browsers; a same-document anchor click hands off and keeps the app.
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
