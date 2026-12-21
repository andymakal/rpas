'use client'
/**
 * HealthFactsFields: the light health questions (smoker, health, build, a free
 * notes line), as headless fields over a HealthDraft. It owns the questions and
 * their wording; the host owns the draft, the Save button and the endpoint, so
 * the same fields serve "record a discovery", "record new information" and
 * "correct this entry".
 *
 * Wording is plain and non-clinical on purpose: a general picture for the next
 * person, not an application. Rules (what is valid) live in
 * src/lib/discovery/rules.ts.
 */
import { HEALTH_OPTIONS, TOBACCO_OPTIONS } from '@/lib/discovery/options'
import type { FieldError, HealthDraft } from '@/lib/discovery/rules'
import { cn } from '@/lib/utils'
import { OptionChoice } from './OptionChoice'
import { QuestionPrompt } from './QuestionPrompt'

const fieldCls =
  'w-full rounded-lg border border-surface-border-strong bg-surface-card px-3 py-2 text-base text-ink focus:border-brand-ring focus:outline-none focus:ring-2 focus:ring-brand-ring/40'

function messageFor(errors: FieldError[], name: string): string | null {
  return errors.find((e) => e.field === name || e.field === `health.${name}`)?.message ?? null
}

function Labeled({
  label,
  htmlFor,
  error,
  children,
  className,
}: {
  label: string
  htmlFor: string
  error: string | null
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('space-y-1', className)}>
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
  return (
    <div className="space-y-5">
      <OptionChoice
        question="Do they use tobacco or nicotine?"
        questionStyle="prompt"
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
      {smokerKnown && (
        <Labeled
          label="Last time used (if they know)"
          htmlFor={`${idPrefix}-last-used`}
          error={messageFor(errors, 'tobacco_last_used')}
          className="max-w-xs"
        >
          <input
            id={`${idPrefix}-last-used`}
            type="date"
            value={value.tobacco_last_used}
            disabled={disabled}
            onChange={(e) => onChange({ tobacco_last_used: e.target.value })}
            className={fieldCls}
          />
        </Labeled>
      )}

      <OptionChoice
        question="How is their health overall?"
        questionStyle="prompt"
        options={HEALTH_OPTIONS}
        value={value.health_rating}
        disabled={disabled}
        onChange={(next) => onChange({ health_rating: next })}
      />

      <div className="space-y-2">
        <QuestionPrompt>Height and weight, if they know</QuestionPrompt>
        <div className="flex flex-wrap items-start gap-3">
          <Labeled label="Feet" htmlFor={`${idPrefix}-ft`} error={messageFor(errors, 'height_ft')} className="w-24">
            <input
              id={`${idPrefix}-ft`}
              inputMode="numeric"
              value={value.height_ft}
              disabled={disabled}
              onChange={(e) => onChange({ height_ft: e.target.value })}
              className={fieldCls}
            />
          </Labeled>
          <Labeled label="Inches" htmlFor={`${idPrefix}-in`} error={messageFor(errors, 'height_in')} className="w-24">
            <input
              id={`${idPrefix}-in`}
              inputMode="numeric"
              value={value.height_in}
              disabled={disabled}
              onChange={(e) => onChange({ height_in: e.target.value })}
              className={fieldCls}
            />
          </Labeled>
          <Labeled label="Weight (lb)" htmlFor={`${idPrefix}-wt`} error={messageFor(errors, 'weight_lb')} className="w-32">
            <input
              id={`${idPrefix}-wt`}
              inputMode="numeric"
              value={value.weight_lb}
              disabled={disabled}
              onChange={(e) => onChange({ weight_lb: e.target.value })}
              className={fieldCls}
            />
          </Labeled>
        </div>
      </div>

      <Labeled label="Anything they want us to know" htmlFor={`${idPrefix}-notes`} error={messageFor(errors, 'notes')}>
        <textarea
          id={`${idPrefix}-notes`}
          rows={2}
          value={value.notes}
          disabled={disabled}
          onChange={(e) => onChange({ notes: e.target.value })}
          placeholder="For example, medications or a recent diagnosis, in their words."
          className={fieldCls}
        />
      </Labeled>

      {showDate && (
        <Labeled
          label="This was true on"
          htmlFor={`${idPrefix}-observed`}
          error={messageFor(errors, 'observed_on')}
          className="max-w-xs"
        >
          <input
            id={`${idPrefix}-observed`}
            type="date"
            value={value.observed_on}
            disabled={disabled}
            onChange={(e) => onChange({ observed_on: e.target.value })}
            className={fieldCls}
          />
        </Labeled>
      )}
      {errors.find((e) => e.field === 'health') && (
        <p role="alert" className="text-base font-semibold text-status-missing-strong">
          {errors.find((e) => e.field === 'health')?.message}
        </p>
      )}
    </div>
  )
}
