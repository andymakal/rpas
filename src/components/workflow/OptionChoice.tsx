'use client'
/**
 * OptionChoice: a single choice among several options, shown as a row of
 * buttons (the many-option cousin of BinaryChoice).
 *
 *   - exactly one option selected at a time;
 *   - clicking the selected option CLEARS it (back to "not answered");
 *   - selecting commits nothing, it only reports the choice to the host.
 *
 * Controlled: the host holds the value. The selected option shows a check as
 * well as the teal fill, so selection is never color alone.
 */
import { Check } from 'lucide-react'
import { WorkflowButton } from './primitives'
import { QuestionPrompt } from './QuestionPrompt'

export interface ChoiceOption<T extends string> {
  value: T
  label: string
}

export function OptionChoice<T extends string>({
  question,
  options,
  value,
  onChange,
  disabled = false,
  questionStyle = 'label',
  hint,
}: {
  question?: string
  options: readonly ChoiceOption<T>[]
  value: T | null
  /** The chosen value, or null when the selected one was clicked again. */
  onChange: (next: T | null) => void
  disabled?: boolean
  /** 'label': small uppercase label. 'prompt': the question IS the decision. */
  questionStyle?: 'label' | 'prompt'
  /** One short line under the question, only when the question is not obvious. */
  hint?: string
}) {
  return (
    <div className="space-y-2">
      {question &&
        (questionStyle === 'prompt' ? (
          <QuestionPrompt>{question}</QuestionPrompt>
        ) : (
          <p className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">{question}</p>
        ))}
      {hint && <p className="text-base text-ink-supporting">{hint}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label={question}>
        {options.map((o) => {
          const selected = value === o.value
          return (
            <WorkflowButton
              key={o.value}
              icon={selected ? Check : undefined}
              selected={selected}
              disabled={disabled}
              onClick={() => onChange(selected ? null : o.value)}
            >
              {o.label}
            </WorkflowButton>
          )
        })}
      </div>
    </div>
  )
}
