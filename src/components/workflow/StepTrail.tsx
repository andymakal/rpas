'use client'
/**
 * StepTrail — the row of steps across the top of a guided working panel, so the
 * worker sees where they are and can go back to change an earlier answer
 * without everything being on the screen at once.
 *
 * The host owns the step list and which step is current; the Lego owns only the
 * display. A finished step shows a check, its label and (optionally) a short
 * summary of the answer, and is a button that returns to that step. The current
 * step is the bright teal circle (you act here). Steps ahead are muted and not
 * clickable, because the worker has not got to them yet.
 */
import { Check } from 'lucide-react'

export type StepTrailItem = {
  key: string
  label: string
  /** The answer given on a finished step, shown under its label. */
  summary?: string | null
  state: 'done' | 'current' | 'upcoming'
}

export function StepTrail({
  steps,
  onGoTo,
}: {
  steps: StepTrailItem[]
  /** Called with the key of a finished step the worker clicked to go back to. */
  onGoTo: (key: string) => void
}) {
  return (
    <ol className="flex flex-wrap items-start gap-x-1 gap-y-2" aria-label="Progress">
      {steps.map((s, i) => {
        const circle = (
          <span
            aria-hidden
            className={[
              'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              s.state === 'current' ? 'bg-brand text-white'
                : s.state === 'done' ? 'bg-brand-subtle text-ink-heading'
                : 'border border-surface-border-strong text-ink-muted',
            ].join(' ')}
          >
            {s.state === 'done' ? <Check className="size-3.5" /> : i + 1}
          </span>
        )
        const text = (
          <span className="min-w-0 text-left">
            <span
              className={[
                'block text-sm leading-tight',
                s.state === 'current' ? 'font-semibold text-ink-heading'
                  : s.state === 'done' ? 'font-medium text-ink' : 'text-ink-muted',
              ].join(' ')}
            >
              {s.label}
            </span>
            {s.state === 'done' && s.summary && (
              <span className="block text-xs leading-tight text-ink-supporting">{s.summary}</span>
            )}
          </span>
        )
        return (
          <li key={s.key} className="flex items-start">
            {i > 0 && <span aria-hidden className="mx-1 mt-3 h-px w-3 bg-surface-border-strong" />}
            {s.state === 'done' ? (
              <button
                type="button"
                onClick={() => onGoTo(s.key)}
                title="Go back to change this answer"
                className="flex items-start gap-1.5 rounded-lg px-1.5 py-1 hover:bg-surface-muted"
              >
                {circle}{text}
              </button>
            ) : (
              <span
                aria-current={s.state === 'current' ? 'step' : undefined}
                className="flex items-start gap-1.5 px-1.5 py-1"
              >
                {circle}{text}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
