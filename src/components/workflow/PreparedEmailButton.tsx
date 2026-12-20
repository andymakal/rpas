'use client'

/**
 * PreparedEmailButton: the one email Lego. Every light screen that opens a
 * prepared email uses it, so an email looks and works the same everywhere: it
 * says who the email goes to and who is copied, and opens it in the employee's
 * mail program (which adds their signature; the employee sends it).
 *
 * The host supplies a PreparedEmail (`@/lib/email/prepared-email`), built with
 * `customerEmail(...)` for an email to a customer so the standard copies (the
 * customer's LSP and agency) are applied. `EmailRecipients` is the same "To /
 * Copy" line on its own, for a screen whose own action opens the email (for
 * example, generating a form first).
 */

import { Mail } from 'lucide-react'
import { WorkflowButton } from './primitives'
import { openPreparedEmail, type PreparedEmail } from '@/lib/email/prepared-email'

/** "To: x · Copy: y, z", so the employee sees who it goes to before it opens. */
export function EmailRecipients({
  email,
  copiesOnly = false,
}: {
  email: PreparedEmail
  /** Show only the Copy line (the LSP and agency addresses), for screens whose
   * contact card already shows the customer's email. Renders nothing when there
   * are no copies. */
  copiesOnly?: boolean
}) {
  if (copiesOnly && email.cc.length === 0) return null
  return (
    <div className="space-y-0.5 text-sm">
      {!copiesOnly && (
        <p className="text-ink-secondary">
          <span className="font-semibold text-ink-supporting">To: </span>
          {email.to ? <span className="text-ink">{email.to}</span> : <span className="italic text-ink-muted">No email on file</span>}
        </p>
      )}
      {email.cc.length > 0 && (
        <p className="text-ink-secondary">
          <span className="font-semibold text-ink-supporting">Copy: </span>
          <span className="text-ink">{email.cc.join(', ')}</span>
        </p>
      )}
    </div>
  )
}

export function PreparedEmailButton({
  email,
  label = 'Open prepared email',
  disabled = false,
  onOpened,
  copiesOnly = false,
}: {
  email: PreparedEmail
  label?: string
  disabled?: boolean
  /** Called after the email is handed to the mail program. */
  onOpened?: () => void
  /** Leave out the To: line when the screen already shows the customer's email. */
  copiesOnly?: boolean
}) {
  return (
    <div className="space-y-2">
      <WorkflowButton
        icon={Mail}
        disabled={disabled}
        onClick={() => {
          openPreparedEmail(email)
          onOpened?.()
        }}
      >
        {label}
      </WorkflowButton>
      <EmailRecipients email={email} copiesOnly={copiesOnly} />
    </div>
  )
}
