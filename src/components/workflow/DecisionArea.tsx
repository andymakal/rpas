/**
 * DecisionArea — the pale teal region that marks where the worker decides. It
 * groups a QuestionPrompt with its answers and the commit action on one tint,
 * with NO border of its own (the tint is the grouping, so cards do not fill up
 * with nested boxes). See "Color vocabulary" in the workflow visual rules.
 */
import type { ReactNode } from 'react'

export function DecisionArea({ children }: { children: ReactNode }) {
  return <div className="space-y-4 rounded-xl bg-brand-subtle p-4">{children}</div>
}
