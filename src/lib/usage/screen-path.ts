/**
 * Screen visit log helpers.
 *
 * The visit log records WHICH SCREEN was opened, not which record. A path like
 * /projects/6d1f.../contact-review?customer_id=... becomes
 * /projects/:id/contact-review, so no customer or project id (and no query
 * string) ever lands in the usage log, and every visit to the same screen counts
 * toward the same row.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMERIC_ID = /^\d{3,}$/

/** The longest screen value we store. */
export const MAX_SCREEN_LENGTH = 200

/**
 * Normalize a browser pathname into a screen value, or null when it is not a
 * loggable internal screen path (not a string, no leading slash, an API path, or
 * the login page).
 */
export function screenFromPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const pathOnly = raw.split('?')[0].split('#')[0].trim()
  if (!pathOnly.startsWith('/')) return null
  const segments = pathOnly
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => (UUID.test(s) || NUMERIC_ID.test(s) ? ':id' : s.toLowerCase()))
  const screen = '/' + segments.join('/')
  if (screen === '/login' || screen.startsWith('/api')) return null
  return screen.slice(0, MAX_SCREEN_LENGTH)
}
