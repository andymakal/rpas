/**
 * Clean an employee-typed history note before it is stored on a history row.
 * Trims, collapses whitespace, and turns square brackets into parentheses so a
 * typed note can never forge one of the machine markers (for example
 * [research-email-not-found]) that history reads drive recommendations from.
 * Capped at 1000 characters. Returns null when nothing is left.
 */
export function cleanEmployeeNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000)
  return cleaned.length > 0 ? cleaned : null
}