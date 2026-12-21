/**
 * DiscoveryGlance: the "at a glance" strip: smoker or non-smoker, has that
 * changed, and overall health, each with when it was last reported. This is what
 * the next person reads first, so the values are large and dark; "Not asked yet"
 * is shown plainly so a gap is never mistaken for a "no".
 *
 * Display only. The host works out the values (src/lib/discovery/rules.ts) and
 * says where they came from (a recorded entry or an older customer record).
 */
import { cn } from '@/lib/utils'

export interface GlanceItem {
  label: string
  value: string
  /** When this was last reported, or where it came from. */
  detail?: string | null
  /** True when there is no answer: reads as a gap, not as a value. */
  missing?: boolean
}

export function DiscoveryGlance({ items }: { items: GlanceItem[] }) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-surface-border bg-surface-card p-4"
        >
          <dt className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">{item.label}</dt>
          <dd
            className={cn(
              'mt-1 text-xl font-semibold leading-snug',
              item.missing ? 'text-status-known-strong' : 'text-ink',
            )}
          >
            {item.value}
          </dd>
          {item.detail && <p className="mt-0.5 text-base text-ink-supporting">{item.detail}</p>}
        </div>
      ))}
    </dl>
  )
}
