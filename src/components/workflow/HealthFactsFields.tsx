'use client'
/**
 * HealthFactsFields: the light health questions (smoker, health, build, notes),
 * as compact headless fields over a HealthDraft. It owns the questions and their
 * wording; the host owns the draft, the Save button and the endpoint, so the same
 * fields serve "record a discovery", "record new information" and "correct this
 * entry". Rules (what is valid) live in src/lib/discovery/rules.ts.
 */
import { HEALTH_OPTIONS, TOBACCO_OPTIONS } from '@/lib/discovery/options'
import type { FieldError, HealthDraft } from '@/lib/discovery/rules'
import { cn } from '@/lib/utils'
import { OptionChoice } from './OptionChoice'

export const compactFieldCls =
  'w-full rounded-md border border-surface-border-strong bg-surface-card px-2.5 py-1.5 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40'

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

/** A small label over an input, with its error under it. */
export function CompactField({
  label,
  htmlFor,
  error,
  children,
  className,
}: {
  label: string
  htmlFor: string
  error?: string | null
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('space-y-0.5', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold uppercase tracking-wide text-ink-supporting">
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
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
  /** Show "This was true on", for recording something that was true earlier. */
  showDate?: boolean
  idPrefix?: string
  disabled?: boolean
}) {
  const smokerKnown = value.tobacco_status === 'former' || value.tobacco_status === 'current'
  const generalError = errors.find((e) => e.field === 'health')?.message
  return (
    <div className="space-y-3">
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

      <div className="flex flex-wrap items-start gap-3">
        <CompactField label="Feet" htmlFor={`${idPrefix}-ft`} error={messageFor(errors, 'height_ft')} className="w-20">
          <select
            id={`${idPrefix}-ft`}
            value={value.height_ft}
            disabled={disabled}
            onChange={(e) => onChange({ height_ft: e.target.value })}
            className={compactFieldCls}
          >
            <option value="">-</option>
            {FEET.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </CompactField>
        <CompactField label="Inches" htmlFor={`${idPrefix}-in`} error={messageFor(errors, 'height_in')} className="w-20">
          <select
            id={`${idPrefix}-in`}
            value={value.height_in}
            disabled={disabled}
            onChange={(e) => onChange({ height_in: e.target.value })}
            className={compactFieldCls}
          >
            <option value="">-</option>
            {INCHES.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </CompactField>
        <CompactField label="Weight (lb)" htmlFor={`${idPrefix}-wt`} error={messageFor(errors, 'weight_lb')} className="w-28">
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
            className={compactFieldCls}
          />
        </CompactField>
        {smokerKnown && (
          <CompactField
            label="Last used"
            htmlFor={`${idPrefix}-last-used`}
            error={messageFor(errors, 'tobacco_last_used')}
            className="w-44"
          >
            <input
              id={`${idPrefix}-last-used`}
              type="date"
              value={value.tobacco_last_used}
              disabled={disabled}
              onChange={(e) => onChange({ tobacco_last_used: e.target.value })}
              className={compactFieldCls}
            />
          </CompactField>
        )}
        {showDate && (
          <CompactField label="True on" htmlFor={`${idPrefix}-observed`} error={messageFor(errors, 'observed_on')} className="w-44">
            <input
              id={`${idPrefix}-observed`}
              type="date"
              value={value.observed_on}
              disabled={disabled}
              onChange={(e) => onChange({ observed_on: e.target.value })}
              className={compactFieldCls}
            />
          </CompactField>
        )}
      </div>

      <CompactField label="Health notes" htmlFor={`${idPrefix}-notes`} error={messageFor(errors, 'notes')}>
        <textarea
          id={`${idPrefix}-notes`}
          rows={2}
          value={value.notes}
          disabled={disabled}
          onChange={(e) => onChange({ notes: e.target.value })}
          className={compactFieldCls}
        />
      </CompactField>
      {generalError && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {generalError}
        </p>
      )}
    </div>
  )
}
