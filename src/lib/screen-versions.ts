/**
 * Screen versions: side-by-side visual comparison of two layouts of one screen.
 *
 * A screen that has an alternate layout reads `?v=a` or `?v=b` from its URL and
 * renders the matching version; the VersionToggle Lego (in the page header)
 * flips between them. Both versions use the same data and the same save
 * routes, so flipping never changes anything but the look.
 *
 * Production always shows version A and hides the toggle. The comparison is a
 * design-review tool for the shared preview and local runs only.
 */
export type ScreenVersion = 'a' | 'b'

/** Whether version switching is available here (everywhere except production). */
export function versionSwitchingEnabled(): boolean {
  return process.env.VERCEL_ENV !== 'production'
}

/** The version to render for a `?v=` query value. Production is always 'a'. */
export function resolveScreenVersion(raw: string | string[] | undefined): ScreenVersion {
  if (!versionSwitchingEnabled()) return 'a'
  const v = Array.isArray(raw) ? raw[0] : raw
  return v === 'b' ? 'b' : 'a'
}
