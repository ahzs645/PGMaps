import { useState } from 'react'
import { GROUPS } from '@/lib/drillholes/sites'

const KEY = 'pgmaps-drillhole-rock-colors'

type Chosen = Record<string, string>

function read(): Chosen {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!saved || typeof saved !== 'object') return {}
    return Object.fromEntries(Object.entries(saved).filter(([, color]) => /^#[0-9a-f]{6}$/.test(String(color))))
  } catch {
    return {}
  }
}

export interface RockColors {
  /** In the order of `GROUPS`. */
  colors: readonly string[]
  isChosen: (group: number) => boolean
  /** null goes back to the page's own colour. */
  choose: (group: number, color: string | null) => void
}

/** Each rock group's colour, a person's own where they chose one. Kept in this browser. */
export function useRockColors(): RockColors {
  const [chosen, setChosen] = useState(read)
  return {
    colors: GROUPS.map(({ color }, group) => chosen[group] ?? color),
    isChosen: (group) => group in chosen,
    choose: (group, color) => {
      const next = { ...chosen }
      if (color) next[group] = color
      else delete next[group]
      setChosen(next)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // Storage full or off: the colour lasts as long as the page.
      }
    },
  }
}
