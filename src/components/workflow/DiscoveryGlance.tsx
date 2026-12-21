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
    <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-lg border border-surface-border bg-surface-card px-3 py-2"
        >
          <dt className="text-sm font-semibold uppercase tracking-wide text-ink-supporting">{item.label}</dt>
          <dd
            className={cn(
              'text-base font-semibold leading-snug',
              item.missing ? 'text-status-known-strong' : 'text-brand-hover',
            )}
          >
            {item.value}
          </dd>
          {item.detail && <p className="text-sm text-ink-supporting">{item.detail}</p>}
        </div>
      ))}
    </dl>
  )
}
