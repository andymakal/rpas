import type { Metadata } from 'next'
import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { FALLBACK_ACTOR_TIME_ZONE, isValidTimeZone } from '@/lib/time'
import { getActorTimeZone } from '@/lib/time/actor-timezone-server'
import { WorkflowPage, WorkflowPageHeader, StatusPanel } from '@/components/workflow'

export const metadata: Metadata = { title: 'Screen Usage' }

export const dynamic = 'force-dynamic'

type UsageRow = {
  screen: string
  visits: number
  people: string[]
  last_visit: string
}

const PERIODS = [7, 30, 90] as const

/** "bob.pfromm@allstate.com" -> "bob.pfromm" */
function shortName(email: string): string {
  return email.includes('@') ? email.split('@')[0] : email
}

/**
 * Screen Usage — which internal screens are actually opened, how often, and by
 * whom, over the last 7, 30 or 90 days. Read from the screen visit log
 * (screen_visits, fed by ScreenVisitLogger). A screen that is not listed had no
 * visits in the period. Record ids are never stored, so /projects/:id/... rows
 * group every project together.
 */
export default async function ScreenUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>
}) {
  const { days: rawDays } = await searchParams
  const parsed = Number(rawDays)
  const days = (PERIODS as readonly number[]).includes(parsed) ? parsed : 30

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('screen_usage_summary', { p_days: days })
  const rows = (data ?? []) as UsageRow[]

  const actorZone = await getActorTimeZone()
  const zone = isValidTimeZone(actorZone) ? actorZone : FALLBACK_ACTOR_TIME_ZONE
  const when = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const totalVisits = rows.reduce((sum, r) => sum + Number(r.visits), 0)

  return (
    <WorkflowPage
      heading={
        <WorkflowPageHeader
          title="Screen Usage"
          actions={
            <div className="inline-flex rounded-lg border border-surface-border bg-surface-card p-0.5">
              {PERIODS.map((p) => (
                <Link
                  key={p}
                  href={`?days=${p}`}
                  replace
                  aria-current={p === days ? 'true' : undefined}
                  className={[
                    'rounded-md px-3 py-1.5 text-sm font-semibold',
                    p === days ? 'bg-brand text-white' : 'text-ink-secondary hover:bg-surface-muted',
                  ].join(' ')}
                >
                  {p} days
                </Link>
              ))}
            </div>
          }
        />
      }
    >
      {error ? (
        <p className="text-base text-status-missing-strong">
          Could not read the visit log: {error.message}
        </p>
      ) : rows.length === 0 ? (
        <StatusPanel tone="empty">No screen visits recorded in the last {days} days.</StatusPanel>
      ) : (
        <div className="space-y-4">
          <p className="text-base text-ink-secondary">
            <span className="font-semibold text-ink">{rows.length}</span> screens opened{' '}
            <span className="font-semibold text-ink">{totalVisits}</span> times in the last {days} days.
            A screen that is not listed had no visits.
          </p>
          <div className="overflow-hidden rounded-2xl border border-surface-border bg-surface-card">
            <table className="w-full text-left text-base">
              <thead className="bg-surface-muted text-sm font-semibold uppercase tracking-[0.06em] text-ink-supporting">
                <tr>
                  <th className="px-4 py-3">Screen</th>
                  <th className="px-4 py-3 text-right">Visits</th>
                  <th className="px-4 py-3">People</th>
                  <th className="px-4 py-3">Last opened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {rows.map((r) => (
                  <tr key={r.screen}>
                    <td className="px-4 py-3 font-mono text-sm font-semibold text-ink">{r.screen}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-ink">{r.visits}</td>
                    <td className="px-4 py-3 text-ink-secondary">
                      {r.people.map(shortName).join(', ')}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">{when.format(new Date(r.last_visit))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </WorkflowPage>
  )
}
