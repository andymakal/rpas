'use client'
/**
 * WorkPanelHeader — the top of a working panel: the direction (what to do now),
 * its mentoring cap, and a quiet count of what is left. The direction is deep teal (the app's voice, see "Color vocabulary" in
 * the workflow visual rules) and never repeats the customer's name, which the
 * contact card already carries. When the page title already says what the work
 * is (Send Introductory Emails), omit the direction: the count then sits beside
 * the mentoring cap on its own, the same shape as Verify Servicing Agent. Each
 * screen supplies its own wording; this piece only arranges it.
 */
import type { ReactNode } from 'react'
import { CallMentorCap } from './CallMentorCap'

export function WorkPanelHeader({
  direction,
  mentoring,
  count,
}: {
  /** The direction, verb first (e.g. "Find email and phone"). Omit it when the
   * page title already states the work. */
  direction?: string
  /** The how-to shown when the mentoring cap is open. */
  mentoring: ReactNode
  /** A RemainingCount, or nothing when there is no list to count. */
  count?: ReactNode
}) {
  if (!direction) {
    return <CallMentorCap heading={count}>{mentoring}</CallMentorCap>
  }
  return (
    <div className="space-y-1">
      <CallMentorCap heading={<span className="text-xl text-ink-heading">{direction}</span>}>
        {mentoring}
      </CallMentorCap>
      {count}
    </div>
  )
}
