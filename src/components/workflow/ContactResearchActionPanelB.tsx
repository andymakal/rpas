'use client'
/**
 * ContactResearchActionPanelB — alternate (Version B) left panel for the Find
 * Missing Contact Information screen, built on the workflow color vocabulary.
 *
 * From top to bottom: the direction in deep teal ("Find email and phone") with
 * the mentoring cap, a quiet count of customers left, any
 * exception note, the search sources (information, no nested boxes), and the
 * decision area: a pale teal region holding the question "Finished
 * researching?" with the commit ("Yes, next") and skip actions. The host owns every behavior;
 * this panel only arranges what it is given.
 */
import type { ReactNode } from 'react'
import { ActionPanel } from './primitives'
import { CallMentorCap } from './CallMentorCap'
import { DoneSkipActions } from './DoneSkipActions'
import { QuestionPrompt } from './QuestionPrompt'

const MENTORING =
  'Search for the customer, then type what you find into the contact card; each value saves as ' +
  'you enter it. Researched, Next records that nothing more could be found for anything still ' +
  'missing, so the customer is not researched again, then opens the next customer. Skip moves on ' +
  'without recording anything, so the customer stays up for later research.'

/** "email, phone, and mailing address" */
function list(items: string[]): string {
  return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(items)
}

export function ContactResearchActionPanelB({
  missing,
  remaining,
  picker,
  notice,
  children,
  errorText = null,
  busy = false,
  onDone,
  onSkip,
}: {
  /** What is still missing, in order, e.g. ['email', 'phone']. Empty when the
   * customer's contact information is now complete. The customer's name is not
   * repeated here: the contact card in the middle already carries it. */
  missing: string[]
  /** How many customers are still to research, this one included. Omit when the
   * open customer is not part of the routine list (a deliberate reopen). */
  remaining?: number
  /** A Pick a customer control, shown under the count and above the search sources. */
  picker?: ReactNode
  /** An exception note shown under the direction (e.g. earlier research found nothing). */
  notice?: ReactNode
  /** The search sources. */
  children: ReactNode
  errorText?: string | null
  busy?: boolean
  onDone: () => void
  onSkip: () => void
}) {
  const heading =
    missing.length > 0 ? `Find ${list(missing)}` : 'Contact information is complete'
  return (
    <ActionPanel>
      <div className="space-y-1">
        <CallMentorCap heading={<span className="text-xl text-ink-heading">{heading}</span>}>
          {MENTORING}
        </CallMentorCap>
        {remaining != null && (
          <p className="text-sm font-medium text-ink-secondary">
            <span className="tabular-nums font-semibold text-ink">{remaining}</span>{' '}
            {remaining === 1 ? 'customer' : 'customers'} left to research
          </p>
        )}
      </div>
      {picker}
      {notice}
      {children}
      {errorText && (
        <p className="rounded-lg border border-tag-blocked-border bg-tag-blocked-fill px-3 py-2 text-base text-tag-blocked-text">
          {errorText}
        </p>
      )}
      {/* The decision area: a pale teal region groups the question with its actions. */}
      <div className="space-y-4 rounded-xl bg-brand-subtle p-4">
        <QuestionPrompt>Finished researching?</QuestionPrompt>
        <DoneSkipActions
          canComplete
          busy={busy}
          doneLabel="Yes, next"
          onDone={onDone}
          onSkip={onSkip}
        />
      </div>
    </ActionPanel>
  )
}
