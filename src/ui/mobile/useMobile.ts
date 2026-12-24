import { useSyncExternalStore } from 'react'
import { native } from '../../platform'

// Phones and tablets get the touch layout; so does a very narrow browser window.
const small = matchMedia('(max-width: 700px), (max-height: 520px) and (pointer: coarse)'), wide = matchMedia('(orientation: landscape)')
const on = (q: MediaQueryList) => (f: () => void) => { q.addEventListener('change', f); return () => q.removeEventListener('change', f) }
export const isMobile = () => native || small.matches
export const useMobile = () => useSyncExternalStore(on(small), isMobile)
export const useLandscape = () => useSyncExternalStore(on(wide), () => wide.matches)
