/**
 * VerifyProgressList — the context column for the Version B verify screen:
 * a progress bar (verified of total) and the policies still to check, with the
 * current one marked. Display only; the host supplies the rows.
 */
import { ContextLabel } from './primitives'

export type VerifyProgressRow = {
  id: string
  policyNumber: string | null
  customerName: string | null
}

export function VerifyProgressList({
  total,
  verified,
  upcoming,
  currentId,
  maxRows = 8,
}: {
  total: number
  verified: number
  /** Policies still unverified, in work order. */
  upcoming: VerifyProgressRow[]
  currentId: string | null
  maxRows?: number
}) {
  const pct = total > 0 ? Math.round((verified / total) * 100) : 0
  const shown = upcoming.slice(0, maxRows)
  const more = upcoming.length - shown.length
  return (
    <section className="space-y-4 rounded-2xl border border-surface-border bg-surface-card p-6">
      <div className="space-y-2">
        <ContextLabel>Progress</ContextLabel>
        <p className="text-base font-semibold text-ink">
          <span className="tabular-nums">{verified}</span> of{' '}
          <span className="tabular-nums">{total}</span> verified
        </p>
        <div
          className="h-3 w-full overflow-hidden rounded-full bg-surface-muted"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="space-y-2">
        <ContextLabel>Still to verify</ContextLabel>
        <ul className="divide-y divide-surface-border">
          {shown.map((r) => (
            <li
              key={r.id}
              className={[
                'flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-base',
                r.id === currentId ? 'font-semibold text-ink' : 'text-ink-secondary',
              ].join(' ')}
            >
              <span>{r.customerName ?? 'Customer name not on file'}</span>
              <span className="font-mono text-sm">{r.policyNumber ?? 'No policy number'}</span>
            </li>
          ))}
        </ul>
        {more > 0 && <p className="text-sm text-ink-supporting">and {more} more</p>}
      </div>
    </section>
  )
}
