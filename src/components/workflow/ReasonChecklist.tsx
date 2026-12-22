'use client'
/**
 * ReasonChecklist: pick any number of reasons from a list, as compact
 * checkboxes in themed columns (family, legacy and value, business and other),
 * so related reasons sit together. The list and each reason's group come from the
 * host (they are data in discovery_reason_types, so the business can edit them);
 * this Lego owns only the multi-select behavior and look. Controlled.
 */
import { REASON_GROUPS, REASON_GROUP_LABELS, type ReasonGroup } from '@/lib/discovery/options'
import { cn } from '@/lib/utils'

export interface ReasonOption {
  code: string
  label: string
  /** Which column it sits in. Missing or unknown goes in the last column. */
  group?: string | null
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
  const groupOf = (r: ReasonOption): ReasonGroup =>
    (REASON_GROUPS as readonly string[]).includes(r.group ?? '')
      ? (r.group as ReasonGroup)
      : REASON_GROUPS[REASON_GROUPS.length - 1]
  return (
    <fieldset className={cn('space-y-1.5', className)}>
      <legend className="text-base font-semibold text-ink-heading">{question}</legend>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        {REASON_GROUPS.map((group) => {
          const items = reasons.filter((r) => groupOf(r) === group)
          if (items.length === 0) return null
          return (
            <div key={group} className="space-y-1">
              <p className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">
                {REASON_GROUP_LABELS[group]}
              </p>
              {items.map((r) => (
                <label
                  key={r.code}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 text-base',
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
          )
        })}
      </div>
    </fieldset>
  )
}
