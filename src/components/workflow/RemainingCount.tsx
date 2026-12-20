/**
 * RemainingCount — the quiet "N customers left to ..." line under a working
 * panel's direction. A count of what is still to do, counting down; the number
 * is dark and semibold, the words are supporting text. The label wording is the
 * host's (singular and plural), so every screen states its own work in the same
 * shape.
 */
export function RemainingCount({
  count,
  one,
  many,
}: {
  count: number
  /** Wording after the number when the count is 1 (e.g. "customer left to research"). */
  one: string
  /** Wording after the number otherwise (e.g. "customers left to research"). */
  many: string
}) {
  return (
    <p className="text-sm font-medium text-ink-secondary" aria-live="polite">
      <span className="tabular-nums font-semibold text-ink">{count}</span> {count === 1 ? one : many}
    </p>
  )
}
