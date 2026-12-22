/**
 * DiscoveryGlance: smoker or non-smoker, has that changed, overall health and
 * build, as four small cards in one row, each with when it was last reported.
 * It sits beside the customer's name, so it must stay short. An answered value is
 * teal; "Not asked yet" is amber, so a gap is never mistaken for a "no".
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
    <dl className="flex flex-wrap gap-2" aria-label="At a glance">
      {items.map((item) => (
        <div
          key={item.label}
          className="min-w-32 rounded-lg border border-surface-border bg-surface-card px-3 py-1"
        >
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-supporting">{item.label}</dt>
          <dd
            className={cn(
              'text-base font-semibold leading-snug',
              item.missing ? 'text-status-known-strong' : 'text-brand-hover',
            )}
          >
            {item.value}
            {item.detail && <span className="ml-1.5 text-sm font-normal text-ink-supporting">{item.detail}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
