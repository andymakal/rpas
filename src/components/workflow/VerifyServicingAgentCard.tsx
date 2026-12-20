'use client'
/**
 * VerifyServicingAgentCard — the self-contained "verify servicing agent" Lego.
 *
 * One policy at a time: the count left, whose policy it is, the policy number
 * with a Copy button, the question "Does Everlake show we are the servicing
 * agent?", and Save and Next. A host supplies the current policy, the
 * remaining-to-check count, and the save/skip intent handlers; the card carries
 * NO data fetching and NO knowledge of where the policies come from, so it sits
 * on any surface unchanged.
 *
 * It is pure COMPOSITION of smaller Legos: CallMentorCap (the how-to, opened on
 * demand), CopyField (policy number + Copy), BinaryChoice (the answer toggle)
 * and DoneSkipActions (commit / abandon). The interaction guarantees come from
 * those Legos: the answers only SELECT (toggle on/off, switchable) and only
 * Save and Next COMMITS (grayed until an answer is chosen), so a stray click
 * never records a wrong answer.
 *
 * Color follows the workflow visual rules: the question is deep teal (the app's
 * voice), the customer and policy facts are dark slate (information), the Copy
 * button is teal (the first action), and the question, answers and commit
 * action sit together on a pale teal decision region.
 */
import { useEffect, useState } from 'react'
import { CircleCheck, CircleX } from 'lucide-react'
import { ActionPanel } from './primitives'
import { CallMentorCap } from './CallMentorCap'
import { DoneSkipActions } from './DoneSkipActions'
import { CopyField } from './CopyField'
import { BinaryChoice } from './BinaryChoice'

/** The how-to shown in the mentoring cap. */
const MENTORING =
  'Copy the policy number, search it in the Everlake Agent Portal Contract Look-Up, then record ' +
  'whether a contract was found. If a contract comes up we are the servicing agent; if Everlake ' +
  'can’t find it, we are not.'

export function VerifyServicingAgentCard({
  policyNumber,
  customerName,
  carrier,
  remaining,
  busy = false,
  errorText = null,
  onRecord,
  onSkip,
}: {
  /** The policy number to verify (shown large, with a Copy button). */
  policyNumber: string | null
  /** Whose policy this is, shown above the policy number. */
  customerName: string | null
  carrier: string | null
  /** How many policies are still unverified (counts DOWN to zero). */
  remaining: number
  /** Whether a save is in flight (disables the controls). */
  busy?: boolean
  /** An error to show under the controls, or null. */
  errorText?: string | null
  /** Commit the answer for the current policy: true = we ARE the servicing
   * agent, false = we are NOT. The host persists and advances. */
  onRecord: (isServicingAgent: boolean) => void
  /** Leave the current policy unresolved and move to the next. */
  onSkip: () => void
}) {
  const [choice, setChoice] = useState<'yes' | 'no' | null>(null)
  // Clear the pending choice whenever the policy changes, so a selection never
  // carries from one policy to the next.
  useEffect(() => { setChoice(null) }, [policyNumber])
  return (
    <ActionPanel>
      <CallMentorCap
        heading={
          <>
            <span className="tabular-nums">{remaining}</span>{' '}
            {remaining === 1 ? 'policy' : 'policies'} left to verify
          </>
        }
      >
        {MENTORING}
      </CallMentorCap>
      <div>
        <p className="text-xl font-semibold text-ink">{customerName ?? 'Customer name not on file'}</p>
        {carrier && <p className="text-base font-medium text-ink-secondary">{carrier}</p>}
      </div>
      <CopyField
        label="Policy number"
        value={policyNumber}
        mono
        copiedNotice="below"
        copyButton="brand"
        className="rounded-xl border border-surface-border bg-surface-muted/40 p-4"
      />
      {/* The decision area: a pale teal region (no extra border) groups the
          question with its answers and the commit action. */}
      <div className="space-y-4 rounded-xl bg-brand-subtle p-4">
        <BinaryChoice
          question="Does Everlake show we are the servicing agent?"
          options={[
            { value: 'yes', label: 'Contract found: we are', icon: CircleCheck },
            { value: 'no', label: 'Not found: we aren’t', icon: CircleX },
          ]}
          value={choice}
          onChange={setChoice}
          disabled={busy}
          questionStyle="prompt"
        />
        <DoneSkipActions
          canComplete={choice !== null}
          busy={busy}
          doneLabel="Save and Next"
          onDone={() => { if (choice) onRecord(choice === 'yes') }}
          onSkip={onSkip}
        />
      </div>
      {errorText && <p className="text-sm text-status-missing-strong">{errorText}</p>}
    </ActionPanel>
  )
}
