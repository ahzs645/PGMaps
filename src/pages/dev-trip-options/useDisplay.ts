import { useCallback, useState } from 'react'
import { readDisplay, type Display } from './display'

const KEY = 'pgmaps-trip-options-display'

const kept = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** What the page shows, for every trip in this browser. */
export function useDisplay(): [Display, (next: Display) => void] {
  const [display, setDisplay] = useState(() => readDisplay(kept()))
  const set = useCallback((next: Display) => {
    setDisplay(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // Storage refused: it holds until the page closes.
    }
  }, [])
  return [display, set]
}
