'use client'
/**
 * ReasonChecklist: pick any number of reasons from a list (the checkboxes for
 * "What made you look into this?"). The list is supplied by the host (it comes
 * from the discovery_reason_types table, so the business can edit it); this
 * Lego owns only the multi-select behavior and look.
 *
 * Each picked reason shows a check as well as the teal fill, so selection is
 * never color alone. Controlled: the host holds the picked codes.
 */
import { Check } from 'lucide-react'
import { WorkflowButton } from './primitives'
import { QuestionPrompt } from './QuestionPrompt'

export interface ReasonOption {
  code: string
  label: string
}

export function ReasonChecklist({
  question,
  reasons,
  value,
  onChange,
  disabled = false,
}: {
  question: string
  reasons: readonly ReasonOption[]
  value: readonly string[]
  onChange: (next: string[]) => void
  disabled?: boolean
}) {
  function toggle(code: string) {
    onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code])
  }
  return (
    <div className="space-y-2">
      <QuestionPrompt>{question}</QuestionPrompt>
      <div className="flex flex-wrap gap-2" role="group" aria-label={question}>
        {reasons.map((r) => {
          const on = value.includes(r.code)
          return (
            <WorkflowButton
              key={r.code}
              icon={on ? Check : undefined}
              selected={on}
              disabled={disabled}
              onClick={() => toggle(r.code)}
            >
              {r.label}
            </WorkflowButton>
          )
        })}
      </div>
    </div>
  )
}
