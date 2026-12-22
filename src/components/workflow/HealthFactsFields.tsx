'use client'
/**
 * HealthFactsFields: the light health questions (tobacco, health, build, notes),
 * as compact headless fields over a HealthDraft. Each question is one line; the
 * build row holds height, weight and the health notes together. The host owns the
 * draft, the Save button and the endpoint, so the same fields serve "record a
 * discovery", "record new information" and "correct this entry". Rules (what is
 * valid) live in src/lib/discovery/rules.ts.
 */
import { HEALTH_OPTIONS, TOBACCO_OPTIONS } from '@/lib/discovery/options'
import type { FieldError, HealthDraft } from '@/lib/discovery/rules'
import { cn } from '@/lib/utils'
import { OptionChoice } from './OptionChoice'

export const compactFieldCls =
  'rounded-md border border-surface-border-strong bg-surface-card px-2 py-1 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40'

/** Free text that is one line until it needs more (where the browser supports it). */
export const compactTextCls = `${compactFieldCls} w-full field-sizing-content min-h-9 resize-y`

/** Height is picked, not typed, so a height like 2 ft 15 in cannot be entered. */
const FEET = [1, 2, 3, 4, 5, 6, 7, 8]
const INCHES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const WEIGHT_MIN = 3
const WEIGHT_MAX = 800

/** Digits only, and never above the top of the range. */
function clampWeight(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits === '') return ''
  return String(Math.min(Number(digits), WEIGHT_MAX))
}

function messageFor(errors: FieldError[], name: string): string | null {
  return errors.find((e) => e.field === name || e.field === `health.${name}`)?.message ?? null
}

/** A label with its input. `inline` puts the label beside the input (one line);
 * otherwise it sits above. The error always shows under the pair. */
export function CompactField({
  label,
  htmlFor,
  error,
  children,
  className,
  inline = false,
}: {
  label: string
  htmlFor: string
  error?: string | null
  children: React.ReactNode
  className?: string
  inline?: boolean
}) {
  return (
    <div className={cn(inline ? 'flex flex-wrap items-center gap-x-2' : 'space-y-0.5', className)}>
      <label
        htmlFor={htmlFor}
        className={cn(
          'text-sm font-semibold uppercase tracking-wide text-ink-supporting',
          inline ? 'shrink-0' : 'block',
        )}
      >
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className={cn('text-base font-semibold text-status-missing-strong', inline && 'basis-full')}>
          {error}
        </p>
      )}
    </div>
  )
}

export function HealthFactsFields({
  value,
  onChange,
  errors = [],
  showDate = false,
  idPrefix = 'health',
  disabled = false,
}: {
  value: HealthDraft
  onChange: (patch: Partial<HealthDraft>) => void
  errors?: FieldError[]
  /** Show "True on", for recording something that was true earlier. */
  showDate?: boolean
  idPrefix?: string
  disabled?: boolean
}) {
  const smokerKnown = value.tobacco_status === 'former' || value.tobacco_status === 'current'
  const generalError = errors.find((e) => e.field === 'health')?.message
  const selectCls = cn(compactFieldCls, 'w-16')
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <OptionChoice
          question="Tobacco"
          options={TOBACCO_OPTIONS}
          value={value.tobacco_status}
          disabled={disabled}
          onChange={(next) =>
            onChange({
              tobacco_status: next,
              // A non-smoker has no last time used.
              ...(next === 'never' || next == null ? { tobacco_last_used: '' } : {}),
            })
          }
        />
        {smokerKnown && (
          <CompactField
            inline
            label="Last used"
            htmlFor={`${idPrefix}-last-used`}
            error={messageFor(errors, 'tobacco_last_used')}
          >
            <input
              id={`${idPrefix}-last-used`}
              type="date"
              value={value.tobacco_last_used}
              disabled={disabled}
              onChange={(e) => onChange({ tobacco_last_used: e.target.value })}
              className={cn(compactFieldCls, 'w-40')}
            />
          </CompactField>
        )}
      </div>
      {messageFor(errors, 'tobacco_status') && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {messageFor(errors, 'tobacco_status')}
        </p>
      )}
      <OptionChoice
        question="Health"
        options={HEALTH_OPTIONS}
        value={value.health_rating}
        disabled={disabled}
        onChange={(next) => onChange({ health_rating: next })}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <CompactField inline label="Height" htmlFor={`${idPrefix}-ft`} error={messageFor(errors, 'height_ft')}>
          <select
            id={`${idPrefix}-ft`}
            aria-label="Height, feet"
            value={value.height_ft}
            disabled={disabled}
            onChange={(e) => onChange({ height_ft: e.target.value })}
            className={selectCls}
          >
            <option value="">-</option>
            {FEET.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
          <span className="text-base text-ink-secondary">ft</span>
          <select
            id={`${idPrefix}-in`}
            aria-label="Height, inches"
            value={value.height_in}
            disabled={disabled}
            onChange={(e) => onChange({ height_in: e.target.value })}
            className={selectCls}
          >
            <option value="">-</option>
            {INCHES.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
          <span className="text-base text-ink-secondary">in</span>
        </CompactField>
        <CompactField inline label="Weight" htmlFor={`${idPrefix}-wt`} error={messageFor(errors, 'weight_lb')}>
          <input
            id={`${idPrefix}-wt`}
            type="number"
            inputMode="numeric"
            min={WEIGHT_MIN}
            max={WEIGHT_MAX}
            step={1}
            value={value.weight_lb}
            disabled={disabled}
            onChange={(e) => onChange({ weight_lb: clampWeight(e.target.value) })}
            className={cn(compactFieldCls, 'w-24')}
          />
          <span className="text-base text-ink-secondary">lb</span>
        </CompactField>
        {showDate && (
          <CompactField inline label="True on" htmlFor={`${idPrefix}-observed`} error={messageFor(errors, 'observed_on')}>
            <input
              id={`${idPrefix}-observed`}
              type="date"
              value={value.observed_on}
              disabled={disabled}
              onChange={(e) => onChange({ observed_on: e.target.value })}
              className={cn(compactFieldCls, 'w-40')}
            />
          </CompactField>
        )}
        <CompactField
          inline
          label="Health notes"
          htmlFor={`${idPrefix}-notes`}
          error={messageFor(errors, 'notes')}
          className="min-w-52 flex-1 flex-nowrap"
        >
          <textarea
            id={`${idPrefix}-notes`}
            rows={1}
            value={value.notes}
            disabled={disabled}
            onChange={(e) => onChange({ notes: e.target.value })}
            className={cn(compactTextCls, 'flex-1')}
          />
        </CompactField>
      </div>
      {generalError && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {generalError}
        </p>
      )}
    </div>
  )
}
