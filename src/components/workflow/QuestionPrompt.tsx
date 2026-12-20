/**
 * QuestionPrompt — a question the worker is asked. Deep teal (the app's voice),
 * semibold, sentence case, larger than body text, so a question reads as
 * different from the information (dark slate) around it. See "Color vocabulary"
 * in the workflow visual rules.
 */
import type { ReactNode } from 'react'

export function QuestionPrompt({ children }: { children: ReactNode }) {
  return <p className="text-lg font-semibold text-ink-heading">{children}</p>
}
