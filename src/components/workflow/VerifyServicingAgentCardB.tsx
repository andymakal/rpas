'use client'
/**
 * VerifyServicingAgentCardB — alternate layout (Version B) of the verify
 * servicing agent card, for visual comparison with VerifyServicingAgentCard.
 *
 * Same props contract and interaction guarantees as version A (the answer only
 * SELECTS, only Save and Next COMMITS, Skip abandons), so the host swaps one for
 * the other with no other change. B is the stripped-down layout for a
 * five-second task: the count left, whose policy it is, the policy number with
 * Copy, what Everlake showed, and Save and Next. The how-to is in the mentoring
 * cap, like every other mentoring surface; there is no on-screen commentary.
 */
import { useEffect, useState } from 'react'
import { CircleCheck, CircleX } from 'lucide-react'
import { ActionPanel } from './primitives'
import { CallMentorCap } from './CallMentorCap'
import { DoneSkipActions } from './DoneSkipActions'
import { CopyField } from './CopyField'
import { BinaryChoice } from './BinaryChoice'
import { VERIFY_SERVICING_AGENT_MENTORING } from './VerifyServicingAgentCard'

export function VerifyServicingAgentCardB({
  policyNumber,
  customerName,
  carrier,
  remaining,
  busy = false,
  errorText = null,
  onRecord,
  onSkip,
}: {
  policyNumber: string | null
  /** Whose policy this is, shown above the policy number. */
  customerName: string | null
  carrier: string | null
  /** How many policies are still unverified (counts DOWN to zero). */
  remaining: number
  busy?: boolean
  errorText?: string | null
  /** true = we ARE the servicing agent, false = we are NOT. */
  onRecord: (isServicingAgent: boolean) => void
  onSkip: () => void
}) {
  const [choice, setChoice] = useState<'yes' | 'no' | null>(null)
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
        {VERIFY_SERVICING_AGENT_MENTORING}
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
      {/* The decision area: a pale teal region (no extra border) groups the question
          with its answers and the commit action. */}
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
