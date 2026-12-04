/**
 * Insurance age for re-quoting: age NEAREST birthday, so a person's rated age
 * goes up at their half-birthday (six months after the birthday), which is how
 * the carriers we quote treat it.
 *
 * Works on calendar dates only ('YYYY-MM-DD'), in UTC parts, so no time zone can
 * move a date by a day. Needs an EXACT date of birth; a partial one (month/year
 * or year only) cannot place a half-birthday, so callers get null.
 *
 * Pure module: no imports, no I/O. Tested in insurance-age.test.ts.
 */

type YMD = { y: number; m: number; d: number }

function parse(iso: string | null | undefined): YMD | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** The given month/day in year y, clamping a Feb 29 (or a 31st) to month end. */
function anniversary(y: number, m: number, d: number): YMD {
  return { y, m, d: Math.min(d, daysInMonth(y, m)) }
}

/** Add whole months, clamping the day to the target month's end. */
function addMonths(a: YMD, months: number): YMD {
  const idx = a.y * 12 + (a.m - 1) + months
  const y = Math.floor(idx / 12)
  const m = (idx % 12) + 1
  return anniversary(y, m, a.d)
}

function cmp(a: YMD, b: YMD): number {
  return a.y - b.y || a.m - b.m || a.d - b.d
}

function iso(a: YMD): string {
  return `${a.y}-${String(a.m).padStart(2, '0')}-${String(a.d).padStart(2, '0')}`
}

/** Age last birthday on `on`. */
function ageLast(dob: YMD, on: YMD): number {
  let age = on.y - dob.y
  if (cmp(anniversary(on.y, dob.m, dob.d), on) > 0) age -= 1
  return age
}

/** Insurance age (nearest birthday) on a date, or null without an exact DOB. */
export function insuranceAge(dobIso: string | null | undefined, onIso: string): number | null {
  const dob = parse(dobIso)
  const on = parse(onIso)
  if (!dob || !on || cmp(on, dob) < 0) return null
  const last = ageLast(dob, on)
  const lastBirthday = anniversary(dob.y + last, dob.m, dob.d)
  const half = addMonths(lastBirthday, 6)
  return cmp(on, half) >= 0 ? last + 1 : last
}

/** The next date the insurance age goes up, strictly after `onIso`. */
export function nextAgeChange(dobIso: string | null | undefined, onIso: string): string | null {
  const dob = parse(dobIso)
  const on = parse(onIso)
  if (!dob || !on) return null
  const last = ageLast(dob, on)
  const half = addMonths(anniversary(dob.y + last, dob.m, dob.d), 6)
  if (cmp(half, on) > 0) return iso(half)
  return iso(addMonths(anniversary(dob.y + last + 1, dob.m, dob.d), 6))
}

export interface AgeSinceQuote {
  ageAtQuote: number
  ageNow: number
  /** True when the rated age has gone up since the quote was given. */
  changed: boolean
  /** When the rated age next goes up. */
  nextChange: string | null
}

/**
 * Has the customer's rated age changed since they were quoted? Null when the DOB
 * is not exact or the quote date is unknown.
 */
export function ageSinceQuote(
  dobIso: string | null | undefined,
  quotedOnIso: string | null | undefined,
  todayIso: string,
): AgeSinceQuote | null {
  if (!quotedOnIso) return null
  const atQuote = insuranceAge(dobIso, quotedOnIso.slice(0, 10))
  const now = insuranceAge(dobIso, todayIso)
  if (atQuote == null || now == null) return null
  return { ageAtQuote: atQuote, ageNow: now, changed: now > atQuote, nextChange: nextAgeChange(dobIso, todayIso) }
}
