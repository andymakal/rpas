'use client'
/**
 * OptionChoice: a single choice among several options, as compact radio
 * buttons on one line, the question on the left.
 *
 *   - exactly one option selected at a time;
 *   - clicking the selected option CLEARS it (back to "not answered");
 *   - selecting commits nothing, it only reports the choice to the host.
 *
 * Controlled: the host holds the value. Native radio inputs, so keyboard and
 * screen-reader behavior come with the browser.
 */
import { useId } from 'react'
import { cn } from '@/lib/utils'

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
  className,
}: {
  question?: string
  options: readonly ChoiceOption<T>[]
  value: T | null
  /** The chosen value, or null when the selected one was clicked again. */
  onChange: (next: T | null) => void
  disabled?: boolean
  className?: string
}) {
  const name = useId()
  return (
    <div
      role="radiogroup"
      aria-label={question}
      className={cn('flex flex-wrap items-center gap-x-4 gap-y-1', className)}
    >
      {question && <span className="text-base font-semibold text-ink-heading sm:w-48">{question}</span>}
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 text-base',
            value === o.value ? 'font-semibold text-brand-hover' : 'text-ink',
          )}
        >
          <input
            type="radio"
            name={name}
            checked={value === o.value}
            disabled={disabled}
            onChange={() => onChange(o.value)}
            // A radio cannot be un-picked natively; clicking the picked one clears it.
            onClick={() => {
              if (value === o.value) onChange(null)
            }}
            className="size-4 accent-brand"
          />
          {o.label}
        </label>
      ))}
    </div>
  )
}
