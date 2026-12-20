'use client'
/**
 * ScreenVisitLogger — records each internal screen the signed-in employee opens
 * (see /api/screen-visits and the Screen Usage page). Mounted once in the
 * internal layout, like ActorTimeZoneSync, and renders nothing.
 *
 * It logs when the pathname changes, including the first load. A change in the
 * query string alone (the Version toggle, a deep-linked customer) is not a new
 * visit. The call is best effort: a failure is reported to the browser console
 * and never interrupts the employee's work.
 */
import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

export function ScreenVisitLogger() {
  const pathname = usePathname()
  const lastLogged = useRef<string | null>(null)

  useEffect(() => {
    if (!pathname || lastLogged.current === pathname) return
    lastLogged.current = pathname
    fetch('/api/screen-visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
      keepalive: true,
    })
      .then((res) => {
        if (!res.ok) console.warn('Screen visit not recorded:', res.status)
      })
      .catch((err) => console.warn('Screen visit not recorded:', err))
  }, [pathname])

  return null
}
