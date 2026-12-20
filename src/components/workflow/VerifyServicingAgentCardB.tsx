'use client'
/**
 * VerifyServicingAgentCardB — alternate layout (Version B) of the verify
 * servicing agent card, for visual comparison with VerifyServicingAgentCard.
 *
 * Same props contract and the same interaction guarantees as version A (Yes/No
 * only SELECTS, only Done COMMITS, Skip abandons), so the host swaps one for the
 * other without any other change. What differs is the layout: whose policy it
 * is is shown up front, the lookup steps are always visible instead of tucked
 * into the mentoring cap, the two answers say what the operator saw in Everlake,
 * and a "what happens next" line closes the card.
 */
import { useEffect, useState } from 'react'
import { CircleCheck, CircleX } from 'lucide-react'
import { ActionPanel, NextNote } from './primitives'
import { Divider } from './Divider'
import { DoneSkipActions } from './DoneSkipActions'
import { CopyField } from './CopyField'
import { BinaryChoice } from './BinaryChoice'

export function VerifyServicingAgentCardB({
  policyNumber,
  customerName,
  carrier,
  busy = false,
  errorText = null,
  onRecord,
  onSkip,
}: {
  policyNumber: string | null
  /** Whose policy this is, shown above the policy number. */
  customerName: string | null
  carrier: string | null
  busy?: boolean
  errorText?: string | null
  /** true = we ARE the servicing agent, false = we are NOT. */
  onRecord: (isServicingAgent: boolean) => void
  onSkip: () => void
}) {
  const [choice, setChoice] = useState<'yes' | 'no' | null>(null)
  useEffect(() => { setChoice(null) }, [policyNumber])
  return (
    <ActionPanel heading="Look this policy up in Everlake">
      <div>
        <p className="text-xl font-semibold text-ink">{customerName ?? 'Customer name not on file'}</p>
        {carrier && <p className="text-base font-medium text-ink-secondary">{carrier}</p>}
      </div>
      <CopyField
        label="Policy number"
        value={policyNumber}
        mono
        className="rounded-xl border border-surface-border bg-surface-muted/40 p-4"
      />
      <ol className="list-decimal space-y-1 pl-5 text-base text-ink-secondary">
        <li>Copy the policy number.</li>
        <li>Search it in the Everlake Agent Portal, Contract Look-Up.</li>
        <li>Record what came back.</li>
      </ol>
      <Divider className="my-2" />
      <BinaryChoice
        question="What did Everlake show?"
        options={[
          { value: 'yes', label: 'Contract found: we are the servicing agent', icon: CircleCheck },
          { value: 'no', label: 'Not found: we are not', icon: CircleX },
        ]}
        value={choice}
        onChange={setChoice}
        disabled={busy}
      />
      <DoneSkipActions
        canComplete={choice !== null}
        busy={busy}
        onDone={() => { if (choice) onRecord(choice === 'yes') }}
        onSkip={onSkip}
      />
      <NextNote>Done saves the answer and opens the next policy.</NextNote>
      {errorText && <p className="text-sm text-status-missing-strong">{errorText}</p>}
    </ActionPanel>
  )
}
