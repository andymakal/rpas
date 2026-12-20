/**
 * AddNotesReminder — the amber "add your notes before you move on" box that
 * sits directly above a step's commit button. The notes field itself is the
 * amber "Additional notes for history" box in the history column; this reminder
 * uses the same amber so the worker connects the two. The host supplies an
 * optional line saying what is worth writing down for this particular outcome.
 */
import type { ReactNode } from 'react'
import { StickyNote } from 'lucide-react'

export function AddNotesReminder({ children }: { children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-status-known-border bg-status-known-soft p-3 text-base text-ink">
      <StickyNote className="mt-1 size-4 shrink-0 text-status-known-strong" aria-hidden />
      <div className="space-y-1">
        <p className="font-semibold text-status-known-strong">
          Please add any additional notes before you move on.
        </p>
        {children && <p className="text-sm text-ink-secondary">{children}</p>}
      </div>
    </div>
  )
}
