/**
 * VersionToggle — the "Version A / Version B" switch for comparing two layouts
 * of one screen. Each side is a plain link to the same page with `?v=a` or
 * `?v=b`, so the screen (a server page) re-renders in the chosen version and
 * the address can be shared or bookmarked. Rendered in the page header's
 * `actions`; the page decides whether to show it (see `@/lib/screen-versions`).
 * Pass `keep` with any other query values the page needs (for example a
 * deep-linked customer id) so flipping versions does not drop them.
 */
import Link from 'next/link'
import type { ScreenVersion } from '@/lib/screen-versions'

const OPTIONS: { value: ScreenVersion; label: string }[] = [
  { value: 'a', label: 'Version A' },
  { value: 'b', label: 'Version B' },
]

export function VersionToggle({
  current,
  keep,
}: {
  current: ScreenVersion
  keep?: Record<string, string | undefined>
}) {
  const extra = Object.entries(keep ?? {}).filter(
    (e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0,
  )
  return (
    <div
      role="group"
      aria-label="Screen version"
      className="inline-flex rounded-lg border border-surface-border bg-surface-card p-0.5"
    >
      {OPTIONS.map((o) => {
        const active = o.value === current
        const query = new URLSearchParams([...extra, ['v', o.value]]).toString()
        return (
          <Link
            key={o.value}
            href={`?${query}`}
            replace
            aria-current={active ? 'true' : undefined}
            className={[
              'rounded-md px-3 py-1.5 text-sm font-semibold',
              active ? 'bg-brand text-white' : 'text-ink-secondary hover:bg-surface-muted',
            ].join(' ')}
          >
            {o.label}
          </Link>
        )
      })}
    </div>
  )
}
