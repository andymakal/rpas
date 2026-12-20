'use client'
/**
 * WorkPanelHeader — the top of a working panel: the direction (what to do now),
 * its mentoring cap, and a quiet count of what is left. The direction is deep teal (the app's voice, see "Color vocabulary" in
 * the workflow visual rules) and never repeats the customer's name, which the
 * contact card already carries. Each screen supplies its own wording; this piece
 * only arranges them, so every working screen opens the same way.
 */
import type { ReactNode } from 'react'
import { CallMentorCap } from './CallMentorCap'

export function WorkPanelHeader({
  direction,
  mentoring,
  count,
}: {
  /** The direction, verb first (e.g. "Find email and phone"). */
  direction: string
  /** The how-to shown when the mentoring cap is open. */
  mentoring: ReactNode
  /** A RemainingCount, or nothing when there is no list to count. */
  count?: ReactNode
}) {
  return (
    <div className="space-y-1">
      <CallMentorCap heading={<span className="text-xl text-ink-heading">{direction}</span>}>
        {mentoring}
      </CallMentorCap>
      {count}
    </div>
  )
}
