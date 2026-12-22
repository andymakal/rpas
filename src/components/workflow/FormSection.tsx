/**
 * FormSection: one labeled section of a long form. The title sits in a narrow
 * column on the left (it reads as an index down the page: Why, Coverage, Health,
 * Notes) and the section's fields sit to its right. On a narrow screen the title
 * stacks above the fields. Sections are separated by the shared Divider.
 */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function FormSection({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-[5.5rem_minmax(0,1fr)]', className)}>
      <h4 className="pt-0.5 text-sm font-semibold uppercase tracking-wide text-ink-heading">{title}</h4>
      <div className="min-w-0 space-y-2.5">{children}</div>
    </section>
  )
}
