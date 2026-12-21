/**
 * AddNotesReminder — the "add your notes before you move on" callout that sits
 * directly above a step's commit button. It points at the amber "Additional
 * notes for history" box in the history column. It is deliberately stronger
 * than the ordinary amber notices on the panel (thick amber left bar, larger
 * bold text, an arrow toward the notes box) so it stands out from them instead
 * of reading as one more yellow box. The host supplies an optional line saying
 * what is worth writing down for this particular outcome, and may replace the
 * headline.
 */
import type { ReactNode } from 'react'
import { ArrowRight, StickyNote } from 'lucide-react'

export function AddNotesReminder({
  children,
  title = 'Please add any additional notes before you move on.',
}: {
  children?: ReactNode
  title?: string
}) {
  return (
    <div className="flex items-start gap-3 rounded-r-xl border-l-8 border-status-known-strong bg-status-known-soft py-3 pl-3 pr-4">
      <StickyNote className="mt-0.5 size-6 shrink-0 text-status-known-strong" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-lg font-bold leading-snug text-status-known-strong">{title}</p>
        {children && <p className="text-base text-ink">{children}</p>}
      </div>
      <ArrowRight className="mt-0.5 size-6 shrink-0 text-status-known-strong" aria-hidden />
    </div>
  )
}
