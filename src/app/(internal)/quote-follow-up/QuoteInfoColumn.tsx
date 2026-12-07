'use client'
/**
 * QuoteInfoColumn: the INFORMATION column of the Quote Follow-Up workbench.
 *
 * Ordered by what the caller needs, in the order they need it:
 *   1. The quote: what we quoted and when. If the customer's rated age has gone
 *      up since, that flag comes first, because it changes what you say. Who
 *      referred them is one line under the heading (the opener, and the LSP a
 *      quote can be sent back to).
 *   2. Re-quote facts: what the quoting software needs to re-run it. A missing
 *      fact says "Not on file" so the caller knows to ask.
 *   3. Also on this quote: anyone else quoted with them.
 *   4. Customer contact: the shared Customer Contact Card, last. The phone is
 *      already on the Call button; this is where details are confirmed or fixed.
 */
import type { ReactNode } from 'react'
import { CircleAlert, ClipboardList, FileText, Users } from 'lucide-react'
import { CustomerContactCard } from '@/components/workflow'
import { cn } from '@/lib/utils'
import type { QuoteItem } from '@/lib/quote-follow-up/worklist'
import type { NextHistoryEntryPreview } from '@/lib/stewardship/customer-history'
import { daysAgo, money, shortDate } from './format'

function InfoCard({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: typeof FileText
  title: string
  subtitle?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-brand-subtle bg-surface-card p-4 font-workflow">
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <Icon className="size-5 text-brand" aria-hidden />
          <h3 className="text-[22px] font-semibold leading-tight text-ink">{title}</h3>
        </div>
        {subtitle && <p className="mt-1 text-sm text-ink-secondary">{subtitle}</p>}
      </div>
      {children}
    </section>
  )
}

function Fact({ label, value, wide = false }: { label: string; value: ReactNode; wide?: boolean }) {
  const missing = value == null || value === ''
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">{label}</dt>
      <dd className={cn('text-base', missing ? 'italic text-ink-muted' : 'font-semibold text-ink')}>
        {missing ? 'Not on file' : value}
      </dd>
    </div>
  )
}

function cap(s: string | null): string | null {
  if (!s) return null
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')
}

/** "Referred by Lisa Jourdain (lisajourdain3@allstate.com) · McCall, Mike". */
function referralLine(item: QuoteItem): ReactNode {
  if (!item.has_lsp && !item.agency_name) return 'Not referred: no LSP or agency on file.'
  const who = item.lsp_name ?? (item.lsp_email ? item.lsp_email : null)
  return (
    <>
      {who ? (
        <>
          Referred by <span className="font-semibold text-ink">{who}</span>
          {item.lsp_name && item.lsp_email && <span className="text-ink-supporting"> ({item.lsp_email})</span>}
        </>
      ) : (
        'No LSP on file'
      )}
      {item.agency_name && <> · {item.agency_name}</>}
    </>
  )
}

export function QuoteInfoColumn({
  item,
  onContactPreviewChange,
}: {
  item: QuoteItem
  /** The contact card's pending edit, previewed in the history column. */
  onContactPreviewChange?: (preview: NextHistoryEntryPreview | null) => void
}) {
  const ago = daysAgo(item.quoted_at)
  const age = item.requote.age
  return (
    <>
      <InfoCard icon={FileText} title="The quote" subtitle={referralLine(item)}>
        {age?.changed && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Age has changed since the quote: rated {age.ageAtQuote} then, {age.ageNow} now. Re-run the quote
              before discussing price.
            </span>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Fact label="Carrier" value={item.quote.carrier} />
          <Fact label="Product" value={item.quote.product_type} />
          <Fact label="Face amount" value={money(item.quote.face_amount)} />
          <Fact label="Premium (as quoted)" value={money(item.quote.premium)} />
          <Fact
            label="Quoted"
            value={item.quoted_at ? `${shortDate(item.quoted_at)}${ago != null ? ` (${ago} days ago)` : ''}` : null}
          />
          <Fact label="Stage" value={item.stage_label} />
          {item.quote.notes && (
            <div className="col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-supporting">Quote notes</dt>
              <dd className="whitespace-pre-line text-base text-ink">{item.quote.notes}</dd>
            </div>
          )}
        </dl>
      </InfoCard>

      <InfoCard icon={ClipboardList} title="Re-quote facts">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Fact
            label="Rated age now"
            value={
              age
                ? `${age.ageNow}${age.changed ? '' : ' (same as at quote)'}`
                : item.requote.dob_partial
                  ? 'Needs full date of birth'
                  : null
            }
          />
          <Fact label="Next age change" value={age?.nextChange ? shortDate(age.nextChange) : null} />
          <Fact label="Gender" value={cap(item.requote.gender)} />
          <Fact label="Tobacco" value={cap(item.requote.tobacco)} />
          <Fact label="Height" value={item.requote.height} />
          <Fact label="Weight" value={item.requote.weight_lbs != null ? `${item.requote.weight_lbs} lbs` : null} />
          <Fact label="State" value={item.requote.state} />
          <Fact label="Health notes" value={item.requote.health_notes} wide />
        </dl>
        <p className="mt-3 text-xs text-ink-supporting">
          Rated age uses the nearest birthday (it goes up at the half-birthday). The full date of birth is on
          the contact card below.
        </p>
      </InfoCard>

      {item.household.length > 0 && (
        <InfoCard icon={Users} title="Also on this quote">
          <ul className="space-y-3">
            {item.household.map((h, i) => (
              <li key={`${h.name}-${i}`} className="text-sm text-ink-secondary">
                <p className="text-base font-semibold text-ink">
                  {h.name}
                  {h.age != null && <span className="ml-1.5 font-normal text-ink-secondary">rated age {h.age}</span>}
                </p>
                <p>
                  {[cap(h.gender), h.tobacco ? `Tobacco: ${cap(h.tobacco)}` : null, h.carrier, h.product_type, money(h.face_amount)]
                    .filter(Boolean)
                    .join(' · ') || 'No other details on file.'}
                </p>
              </li>
            ))}
          </ul>
        </InfoCard>
      )}

      <CustomerContactCard customerId={item.customer_id} onPendingChange={onContactPreviewChange} />
    </>
  )
}
