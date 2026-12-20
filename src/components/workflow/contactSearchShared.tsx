'use client'

/**
 * Shared internals for the contact-search source Legos (GatewaySearchSource,
 * FastPeopleSearchSource) and the ContactSearch subassembly that composes them.
 * Not a public component — the barrel exports the sources and the subassembly,
 * not this. Kept in one place so the bare-cap section header and the source
 * card are identical across every source. (Copying a value is the shared
 * CopyField Lego.)
 */

import { type ReactNode } from 'react'
import { MentorCapButton, MentorCapPanel, useMentorDisclosure } from '@/lib/mentoring/MentorUi'

/** A source's title with its own bare mentoring cap (just the cap, no label —
 * the standard inline pattern). Each source has its own disclosure, so the caps
 * open independently. */
export function SourceHeader({ title, children }: { title: ReactNode; children: ReactNode }) {
  const { open, setOpen } = useMentorDisclosure()
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        {title}
        {!open && <MentorCapButton size="text-lg" onOpen={() => setOpen(true)} />}
      </div>
      {open && <MentorCapPanel onClose={() => setOpen(false)}>{children}</MentorCapPanel>}
    </div>
  )
}

/** The outer bubble each source renders inside, so every source looks identical.
 * Calm look: no box. Sources are separated by a Divider instead of nested borders. */
export function SourceCard({ children, calm = false }: { children: ReactNode; calm?: boolean }) {
  return (
    <div className={calm ? 'space-y-1.5' : 'space-y-1.5 rounded-xl border border-surface-border bg-surface-muted/40 p-3'}>
      {children}
    </div>
  )
}
