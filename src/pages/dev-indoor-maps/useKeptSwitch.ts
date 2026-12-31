import { useState } from 'react'

/** A switch that is remembered in this browser under `key` once it is not as it was at first. */
export function useKeptSwitch(key: string, first: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      const kept = localStorage.getItem(key)
      return kept ? kept === 'on' : first
    } catch {
      return first
    }
  })
  return [
    on,
    (next) => {
      setOn(next)
      try {
        if (next === first) localStorage.removeItem(key)
        else localStorage.setItem(key, next ? 'on' : 'off')
      } catch {
        // It still holds until the page is left.
      }
    },
  ]
}
