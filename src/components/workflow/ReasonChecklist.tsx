'use client'
/**
 * ReasonChecklist: pick any number of reasons from a list, as compact
 * checkboxes in columns. The list is supplied by the host (it comes from the
 * discovery_reason_types table, so the business can edit it); this Lego owns
 * only the multi-select behavior and look. Controlled: the host holds the codes.
 */
import { cn } from '@/lib/utils'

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
  className,
}: {
  question: string
  reasons: readonly ReasonOption[]
  value: readonly string[]
  onChange: (next: string[]) => void
  disabled?: boolean
  className?: string
}) {
  function toggle(code: string) {
    onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code])
  }
  return (
    <fieldset className={cn('space-y-1.5', className)}>
      <legend className="text-base font-semibold text-ink-heading">{question}</legend>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-3">
        {reasons.map((r) => (
          <label
            key={r.code}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 text-base',
              value.includes(r.code) ? 'font-semibold text-brand-hover' : 'text-ink',
            )}
          >
            <input
              type="checkbox"
              checked={value.includes(r.code)}
              disabled={disabled}
              onChange={() => toggle(r.code)}
              className="size-4 accent-brand"
            />
            {r.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
