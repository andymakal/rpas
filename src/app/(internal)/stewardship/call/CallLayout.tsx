'use client'
/**
 * Which layout of the guided call panel to show: 'a' (everything on one page,
 * revealed downward) or 'b' (one step at a time with a step trail). The calling
 * screen reads ?v= on the server and provides it here so the choice does not
 * have to be passed through every layer between the screen and the panel.
 * Design-review only: production always resolves to 'a' (see screen-versions).
 */
import { createContext, useContext } from 'react'
import type { ScreenVersion } from '@/lib/screen-versions'

const CallLayoutContext = createContext<ScreenVersion>('a')

export const CallLayoutProvider = CallLayoutContext.Provider
export function useCallLayout(): ScreenVersion {
  return useContext(CallLayoutContext)
}
